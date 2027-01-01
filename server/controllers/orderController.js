const asyncHandler = require('express-async-handler');
const mongoose = require('mongoose');
const crypto = require('crypto');
const Order = require('../models/orderModel');
const Product = require('../models/productModel');
const Cart = require('../models/cartModel');
const Notification = require('../models/notificationModel');
const Razorpay = require('razorpay');
const { generateInvoicePDF } = require('../services/invoiceService');
const { sendOrderConfirmation } = require('../services/emailService');
const { recordAuditLog } = require('../services/auditService');
const { clearCache } = require('../services/cacheService');
const { sendEmail } = require('../utils/sendEmail');
const { escapeRegex } = require('../utils/regex');
const { generateOrderAccessToken, verifyOrderAccessToken } = require('../utils/orderToken');

const isCodPaymentMethod = (method) => method === 'COD' || method === 'Cash On Delivery';

const isAuthorizedForOrder = (order, req) => {
  if (req.user && req.user.isAdmin) {
    return true;
  }
  if (order.user) {
    const ownerId = order.user._id ? order.user._id.toString() : order.user.toString();
    return Boolean(req.user && ownerId === req.user._id.toString());
  }
  const guestToken = req.headers['x-order-token'] || req.query.token;
  return verifyOrderAccessToken(order._id, guestToken);
};

const restoreOrderStock = async (order) => {
  for (const item of order.orderItems || []) {
    const qty = Number(item.quantity || item.qty || 1);
    const update = { $inc: { countInStock: qty } };
    if (item.variant) {
      await Product.updateOne(
        { _id: item.product, 'variants.name': item.variant },
        { $inc: { countInStock: qty, 'variants.$.countInStock': qty } }
      );
    } else {
      await Product.findByIdAndUpdate(item.product, update);
    }
  }
  await clearCache('products_all');
  await clearCache('products_top');
};

/**
 * @desc    Create new order
 * @route   POST /api/orders
 * @access  Public / Private (optionalProtect)
 */
const addOrderItems = asyncHandler(async (req, res) => {
  const {
    orderItems,
    shippingAddress,
    paymentMethod,
    paymentReceipt,
    utrNumber,
  } = req.body;

  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    res.status(400);
    throw new Error('No order items');
  }

  // Anti-Fraud UTR validation for Direct P2P UPI transfers
  const cleanedUtr = (utrNumber || '').trim();
  if (cleanedUtr) {
    const existingOrderWithUtr = await Order.findOne({
      utrNumber: cleanedUtr,
      isCancelled: false,
    }).lean();
    if (existingOrderWithUtr) {
      res.status(400);
      throw new Error(`This 12-digit UTR/Reference number (${cleanedUtr}) has already been recorded for order #${existingOrderWithUtr._id.toString().slice(-6)}. Duplicate transactions are not permitted.`);
    }
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const verifiedOrderItems = [];
    const lowStockProducts = [];

    for (const item of orderItems) {
      const qty = Number(item.qty ?? item.quantity);
      if (!Number.isInteger(qty) || qty < 1) {
        throw new Error(`Invalid quantity for product ${item.name || item.product}`);
      }

      const product = await Product.findById(item.product).session(session);
      if (!product) {
        throw new Error(`Product ${item.name || item.product} not found`);
      }

      const matchedVariant = item.variant
        ? product.variants?.find((v) => v.name === item.variant)
        : null;

      let remainingStock = product.countInStock - qty;

      if (matchedVariant) {
        const updatedVariantProduct = await Product.findOneAndUpdate(
          {
            _id: product._id,
            variants: { $elemMatch: { name: item.variant, countInStock: { $gte: qty } } },
          },
          {
            $inc: {
              'variants.$.countInStock': -qty,
              countInStock: -Math.min(qty, Math.max(0, product.countInStock)),
            },
          },
          { session, new: true }
        );

        if (!updatedVariantProduct) {
          throw new Error(
            `Insufficient stock for ${product.name} (${item.variant}). Only ${matchedVariant.countInStock} available, requested ${qty}.`
          );
        }
        const updatedVariant = updatedVariantProduct.variants.find((v) => v.name === item.variant);
        remainingStock = updatedVariant ? updatedVariant.countInStock : updatedVariantProduct.countInStock;
      } else {
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: product._id, countInStock: { $gte: qty } },
          { $inc: { countInStock: -qty } },
          { session, new: true }
        );

        if (!updatedProduct) {
          throw new Error(
            `Insufficient stock for ${product.name}. Only ${product.countInStock} available, requested ${qty}.`
          );
        }
        remainingStock = updatedProduct.countInStock;
      }

      verifiedOrderItems.push({
        name: product.name,
        quantity: qty,
        price: Number(product.price),
        product: product._id,
        image: product.image || item.image || '',
        variant: item.variant || '',
        personalization: item.personalization || '',
      });

      if (remainingStock <= 3) {
        lowStockProducts.push({ name: product.name, remainingStock });
      }
    }

    const serverTotalPrice = Number(
      verifiedOrderItems.reduce((sum, item) => sum + item.price * item.quantity, 0).toFixed(2)
    );

    const order = new Order({
      orderItems: verifiedOrderItems,
      shippingAddress,
      totalPrice: serverTotalPrice,
      paymentMethod: paymentMethod || 'COD',
      paymentReceipt,
      utrNumber: cleanedUtr,
      user: req.user ? req.user._id : undefined,
    });

    const createdOrder = await order.save({ session });

    if (req.user) {
      await Cart.findOneAndUpdate(
        { user: req.user._id },
        { items: [], abandonedEmailSent: false },
        { session }
      );
    }

    await session.commitTransaction();
    session.endSession();

    await clearCache('products_all');
    await clearCache('products_top');

    // Low-stock admin email alerts outside transaction
    for (const lowItem of lowStockProducts) {
      sendEmail({
        to: process.env.ADMIN_EMAIL || 'eclipserapremium@gmail.com',
        subject: `⚠️ Low Stock Alert: ${lowItem.name} (${lowItem.remainingStock} left)`,
        text: `Inventory Warning:\n\nProduct "${lowItem.name}" has reached low inventory threshold.\nRemaining Units: ${lowItem.remainingStock}\n\nPlease restock promptly to avoid stockouts.`,
      }).catch((err) => console.error('Low stock alert email error:', err.message));
    }

    const guestToken = !createdOrder.user ? generateOrderAccessToken(createdOrder._id) : undefined;

    // Asynchronously generate invoice and send email outside the transaction
    (async () => {
      try {
        const pdfBuffer = await generateInvoicePDF(createdOrder);
        await sendOrderConfirmation(createdOrder, pdfBuffer, guestToken);
      } catch (err) {
        console.error('Background Invoice/Email Error:', err);
      }
    })();

    // Broadcast live event to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:created', createdOrder);
    }

    const responsePayload = guestToken
      ? { ...createdOrder.toObject(), guestToken }
      : createdOrder;

    res.status(201).json(responsePayload);
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    res.status(400);
    throw new Error(error.message);
  }
});

/**
 * @desc    Get all orders
 * @route   GET /api/orders
 * @access  Private/Admin
 */
const getOrders = asyncHandler(async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const page = parseInt(req.query.page) || 1;
  const search = req.query.search || '';

  let query = {};
  if (search) {
    if (mongoose.Types.ObjectId.isValid(search)) {
      query._id = search;
    } else {
      const safeSearch = escapeRegex(search);
      query = {
        $or: [
          { 'shippingAddress.email': { $regex: safeSearch, $options: 'i' } },
          { 'shippingAddress.name': { $regex: safeSearch, $options: 'i' } }
        ]
      };
    }
  }

  if (req.query.status) {
    query.fulfillmentStatus = req.query.status;
  }
  
  if (req.query.financialStatus) {
    query.financialStatus = req.query.financialStatus;
  }

  if (req.query.startDate || req.query.endDate) {
    query.createdAt = {};
    if (req.query.startDate) query.createdAt.$gte = new Date(req.query.startDate);
    if (req.query.endDate) {
      const end = new Date(req.query.endDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt.$lte = end;
    }
  }

  const totalCount = await Order.countDocuments(query);
  const orders = await Order.find(query)
    .populate('user', 'id name email')
    .populate('orderItems.product', 'image')
    .skip(limit * (page - 1))
    .limit(limit)
    .sort({ createdAt: -1 })
    .lean();
  
  res.json({
    data: orders,
    page,
    totalPages: Math.ceil(totalCount / limit) || 1,
    totalCount
  });
});

/**
 * @desc    Get logged in user orders
 * @route   GET /api/orders/mine
 * @access  Private
 */
const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .populate('orderItems.product', 'image')
    .sort({ createdAt: -1 })
    .lean();
  res.json(orders);
});

const getOrderById = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('user', 'name email')
    .populate('orderItems.product', 'image')
    .lean();

  if (order) {
    if (isAuthorizedForOrder(order, req)) {
      res.json(order);
    } else {
      res.status(401);
      throw new Error('Not authorized to view this order');
    }
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

const createRazorpayOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);

  if (order) {
    if (!isAuthorizedForOrder(order, req)) {
      res.status(401);
      throw new Error('Not authorized to initiate payment for this order');
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    const options = {
      amount: Math.round(order.totalPrice * 100), // amount in the smallest currency unit
      currency: "INR",
      receipt: `receipt_order_${order._id}`
    };

    try {
      const razorpayOrder = await razorpay.orders.create(options);
      res.json(razorpayOrder);
    } catch (error) {
      res.status(500);
      throw new Error('Razorpay error: ' + error.message);
    }
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

const updateOrderToPaid = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);

  if (order) {
    if (!isAuthorizedForOrder(order, req)) {
      res.status(401);
      throw new Error('Not authorized to update payment for this order');
    }

    if (req.body.razorpay_order_id && req.body.razorpay_signature && process.env.RAZORPAY_KEY_SECRET) {
      const expectedSignature = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(`${req.body.razorpay_order_id}|${req.body.razorpay_payment_id}`)
        .digest('hex');

      if (expectedSignature !== req.body.razorpay_signature) {
        res.status(400);
        throw new Error('Invalid Razorpay payment signature');
      }
    }

    order.isPaid = true;
    order.financialStatus = 'PAID';
    order.paidAt = Date.now();
    order.paymentResult = {
      id: req.body.razorpay_payment_id,
      status: 'success',
      email_address: req.user ? req.user.email : order.shippingAddress.email,
    };

    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }

    // Send admin alert asynchronously
    const itemNames = updatedOrder.orderItems?.map(item => `${item.quantity || 1}x ${item.name}`).join(', ') || 'Items';
    sendEmail({
      to: process.env.ADMIN_EMAIL || 'eclipserapremium@gmail.com',
      subject: `Payment Confirmed: ${itemNames.substring(0, 30)}${itemNames.length > 30 ? '...' : ''}`,
      text: `Payment has been confirmed for: ${itemNames}. Total: INR ${updatedOrder.totalPrice}. Please check the dashboard to fulfill the order.`,
    });

    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

const updateOrderToDelivered = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);

  if (order) {
    order.isDelivered = true;
    order.deliveredAt = Date.now();
    order.fulfillmentStatus = 'DELIVERED';

    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }
    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

/**
 * @desc    Update order fulfillment status (Admin)
 * @route   PUT /api/orders/:id/fulfillment
 * @access  Private/Admin
 */
const updateOrderFulfillment = asyncHandler(async (req, res) => {
  const { status, trackingNumber, note } = req.body;
  const order = await Order.findById(req.params.id).populate('user', 'id name email');

  if (order) {
    order.fulfillmentStatus = status || order.fulfillmentStatus;
    if (trackingNumber !== undefined) order.trackingNumber = trackingNumber;
    if (note !== undefined) order.fulfillmentNote = note;

    if (status === 'DELIVERED') {
      order.isDelivered = true;
      order.deliveredAt = Date.now();
    }

    if (status) {
      order.trackingHistory.push({
        status,
        note: note || '',
        date: Date.now(),
      });
    }

    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }

    const itemNames = order.orderItems?.map(item => `${item.quantity || 1}x ${item.name}`).join(', ') || 'Items';

    // Create a notification for the customer
    let notificationMsg = '';
    const customerFirstName = order.user?.name?.split(' ')[0] || order.shippingAddress?.name?.split(' ')[0] || 'Customer';

    if (status === 'SHIPPED') {
      notificationMsg = `Great news, ${customerFirstName}!\n\nThe items in your recent order (${itemNames}) have been officially shipped and are on their way to you!`;
      if (trackingNumber) notificationMsg += `\n\nTracking Number: ${trackingNumber}`;
      if (note) notificationMsg += `\nAdmin Note: ${note}`;
      notificationMsg += `\n\nThank you for shopping with Eclipsera Premium. We hope you love your purchase!`;
    } else if (status === 'DELIVERED') {
      notificationMsg = `Your Eclipsera order has arrived!\n\nWe have marked your order containing (${itemNames}) as successfully delivered.\n\nWe hope you absolutely love your new items. If you have any questions or concerns, please reply directly to this email.`;
    } else {
      notificationMsg = `Your order containing '${itemNames}' status is now ${status}.`;
      if (trackingNumber) notificationMsg += ` Tracking Number: ${trackingNumber}.`;
      if (note) notificationMsg += ` Note: ${note}`;
    }

    if (order.user) {
      await Notification.create({
        user: order.user._id,
        title: 'Order Status Update',
        message: notificationMsg,
        type: 'order'
      });
    }

    // Send email to customer asynchronously
    const { sendEmail } = require('../utils/sendEmail');
    const customerEmail = order.user?.email || order.shippingAddress?.email;
    
    if (customerEmail) {
      sendEmail({
        to: customerEmail,
        subject: `Order Status Update - Eclipsera (${itemNames.substring(0, 30)}${itemNames.length > 30 ? '...' : ''})`,
        text: notificationMsg,
      });
    }

    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

/**
 * @desc    Download invoice PDF
 * @route   GET /api/orders/:id/invoice
 * @access  Private/Guest
 */
const downloadInvoice = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('user', 'name email')
    .populate('orderItems.product', 'image name');

  if (order) {
    if (!isAuthorizedForOrder(order, req)) {
      res.status(401);
      throw new Error('Not authorized to view this invoice');
    }
    
    try {
      const pdfBuffer = await generateInvoicePDF(order);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="Invoice-EP-${order._id}.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500);
      throw new Error('Failed to generate invoice PDF');
    }
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

/**
 * @desc    Update multiple orders' fulfillment status (Admin)
 * @route   PUT /api/orders/bulk-fulfillment
 * @access  Private/Admin
 */
const bulkUpdateOrderStatuses = asyncHandler(async (req, res) => {
  const { orderIds, status, note } = req.body;

  if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
    res.status(400);
    throw new Error('No order IDs provided for bulk update');
  }

  const orders = await Order.find({ _id: { $in: orderIds } }).populate('user', 'id name email');
  
  if (orders.length === 0) {
    res.status(404);
    throw new Error('No orders found');
  }

  const restoringStatuses = ['CANCELLED', 'RETURN_APPROVED', 'REFUNDED'];

  for (const order of orders) {
    const oldStatus = order.fulfillmentStatus || 'PENDING';
    order.fulfillmentStatus = status;
    
    if (status === 'DELIVERED') {
      order.isDelivered = true;
      order.deliveredAt = Date.now();
    }

    order.trackingHistory.push({
      status,
      note: note || '',
      date: Date.now()
    });

    // CRITICAL: Stock restoration logic
    if (restoringStatuses.includes(status) && !restoringStatuses.includes(oldStatus)) {
      await restoreOrderStock(order);
    }
    
    await order.save();
  }

  await recordAuditLog(`Bulk status update to ${status} for ${orders.length} orders`, 'ORDER');

  res.json({ message: `Successfully updated ${orders.length} orders`, updatedCount: orders.length });
});

/**
 * @desc    Verify manual payment (e.g. PhonePe)
 * @route   PUT /api/orders/:id/verify-payment
 * @access  Private/Admin
 */
const verifyManualPayment = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);

  if (order) {
    order.isVerifiedByAdmin = true;
    order.isPaid = true;
    order.financialStatus = 'PAID';
    order.paidAt = Date.now();
    order.paymentResult = {
      id: order.utrNumber ? `UTR_${order.utrNumber}` : 'MANUAL_P2P_UPI',
      status: 'COMPLETED',
      email_address: req.user.email,
    };

    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }
    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

/**
 * @desc    Get merchant UPI payment config (0% fee direct checkout)
 * @route   GET /api/orders/payment-config
 * @access  Public
 */
const getPaymentConfig = asyncHandler(async (req, res) => {
  res.json({
    merchantUpiId: process.env.MERCHANT_UPI_ID || 'eclipsera@upi',
    merchantName: process.env.MERCHANT_NAME || 'Eclipsera Premium',
  });
});

/**
 * @desc    Cancel order (Admin)
 * @route   PUT /api/orders/:id/cancel
 * @access  Private/Admin
 */
const cancelOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id).populate('user', 'id name email');

  if (order) {
    if (order.isCancelled) {
      res.status(400);
      throw new Error('Order is already cancelled');
    }

    order.isCancelled = true;
    order.cancelReason = req.body.reason || 'No reason provided';
    
    if (order.isPaid || order.financialStatus === 'PAID') {
      order.financialStatus = 'REFUND_PENDING';
    }
    
    const oldStatus = order.fulfillmentStatus || 'PENDING';
    order.fulfillmentStatus = 'CANCELLED';
    order.trackingHistory.push({
      status: 'CANCELLED',
      note: req.body.reason || 'Cancelled by admin',
      date: Date.now()
    });

    const restoringStatuses = ['CANCELLED', 'RETURN_APPROVED', 'REFUNDED'];
    if (!restoringStatuses.includes(oldStatus)) {
      await restoreOrderStock(order);
    }

    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }

    if (order.user) {
      await Notification.create({
        user: order.user._id,
        title: 'Order Cancelled',
        message: `Your order ${order._id} was cancelled. Reason: ${order.cancelReason}`,
        type: 'order'
      });
    }

    await recordAuditLog(`Order ${order._id} cancelled. Reason: ${order.cancelReason}`, 'ORDER');

    // Send email to customer asynchronously
    const { sendEmail } = require('../utils/sendEmail');
    const customerEmail = order.user?.email || order.shippingAddress?.email;
    
    if (customerEmail) {
      const itemNames = order.orderItems?.map(item => `${item.quantity || 1}x ${item.name}`).join(', ') || 'Items';
      const customerFirstName = order.user?.name?.split(' ')[0] || order.shippingAddress?.name?.split(' ')[0] || 'Customer';
      
      let emailMessage = `Hello ${customerFirstName},\n\nWe are writing to let you know that your order containing (${itemNames}) has been cancelled.\n\nReason for cancellation: ${order.cancelReason}\n\nAny payments made have been refunded and should appear in your account within 5-7 business days. We sincerely apologize for any inconvenience this may cause.`;
      
      if (isCodPaymentMethod(order.paymentMethod)) {
        emailMessage = `Hello ${customerFirstName},\n\nWe regret to inform you that we are currently unable to fulfill your Cash on Delivery (COD) order for (${itemNames}).\n\nReason: ${order.cancelReason}\n\nYour order has been cancelled. However, if you would still like to receive these items, please visit our website and place a new order using a prepaid method (Credit Card/UPI). We would love to fulfill it for you!`;
      }
      
      sendEmail({
        to: customerEmail,
        subject: `Order Cancelled - Eclipsera (${itemNames.substring(0, 30)}${itemNames.length > 30 ? '...' : ''})`,
        text: emailMessage,
      });
    }

    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

/**
 * @desc    Mark order as refunded (Admin)
 * @route   PUT /api/orders/:id/refund
 * @access  Private/Admin
 */
const markOrderRefunded = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);

  if (order) {
    if (order.financialStatus !== 'REFUND_PENDING') {
      res.status(400);
      throw new Error('Order is not pending a refund');
    }
    
    order.financialStatus = 'REFUNDED';
    const updatedOrder = await order.save();

    // Broadcast live update to Admin Kanban and Orders list
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('order:updated', updatedOrder);
    }
    
    const { recordAuditLog } = require('../services/auditService');
    await recordAuditLog(`Order ${order._id} marked as REFUNDED`, 'ORDER');
    
    res.json(updatedOrder);
  } else {
    res.status(404);
    throw new Error('Order not found');
  }
});

module.exports = {
  addOrderItems,
  getOrders,
  getMyOrders,
  getOrderById,
  createRazorpayOrder,
  updateOrderToPaid,
  updateOrderToDelivered,
  updateOrderFulfillment,
  downloadInvoice,
  bulkUpdateOrderStatuses,
  verifyManualPayment,
  getPaymentConfig,
  markOrderRefunded,
  cancelOrder,
};
