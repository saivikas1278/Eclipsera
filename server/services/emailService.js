const { sendEmail } = require('../utils/sendEmail');

const sendOrderConfirmation = async (order, pdfBuffer, guestToken = null) => {
  const customerName = order.user?.name || order.shippingAddress?.name || 'Guest';
  const customerEmail = order.user?.email || order.shippingAddress?.email;

  const itemNames = order.orderItems?.map(item => `${item.qty || item.quantity || 1}x ${item.name}`).join(', ') || 'Items not specified';
  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const orderLink = `${baseUrl}/order/${order._id}${guestToken ? `?token=${guestToken}` : ''}`;

  const attachments = pdfBuffer
    ? [{ filename: `Invoice-EP-${order._id}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }]
    : undefined;

  if (customerEmail) {
    await sendEmail({
      to: customerEmail,
      subject: `Order Confirmation - Eclipsera (${itemNames.substring(0, 30)}${itemNames.length > 30 ? '...' : ''})`,
      text: `Thank you for your order! We've received your order for:\n\n${itemNames}\n\nTotal: INR ${order.totalPrice}\n\nTrack your order & download invoice: ${orderLink}\n\nWe are getting it ready to ship!`,
      attachments,
    });
  } else {
    console.warn(`No email found for order ${order._id}, skipping order confirmation email.`);
  }

  const addr = order.shippingAddress;
  const address = addr
    ? `${addr.address || addr.street || ''}, ${addr.city || ''}, ${addr.state || ''} ${addr.postalCode || ''}\nPhone: ${addr.phone || 'Not provided'}`
    : 'No address provided';

  const adminMessage = `A new order has been placed by ${customerName} for a total of INR ${order.totalPrice}.

ITEMS ORDERED:
${itemNames}

SHIPPING ADDRESS:
${address}

Please check the admin dashboard to fulfill it.`;

  const adminEmail = process.env.ADMIN_EMAIL || 'eclipserapremium@gmail.com';
  await sendEmail({
    to: adminEmail,
    subject: `New Order Received! (${itemNames.substring(0, 30)}${itemNames.length > 30 ? '...' : ''})`,
    text: adminMessage,
  });
};

const sendAbandonedCartEmail = async (email, cartItems, discountCode) => {
  sendEmail({
    to: email,
    subject: `You left something beautiful behind!`,
    text: `We noticed you left some beautiful items in your cart. Use code ${discountCode} at checkout for 10% off your entire order.`,
  });
};

module.exports = { sendOrderConfirmation, sendAbandonedCartEmail };
