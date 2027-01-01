const asyncHandler = require('express-async-handler');
const Order = require('../models/orderModel');
const User = require('../models/userModel');
const Product = require('../models/productModel');

/**
 * @desc    Get dashboard stats
 * @route   GET /api/admin/stats
 * @access  Private/Admin
 */
const getDashboardStats = asyncHandler(async (req, res) => {
  // Execute aggregation and counts concurrently without loading full collections into memory
  const [revenueAgg, totalUsers, totalProducts, totalOrders, lowStockItems] = await Promise.all([
    Order.aggregate([
      { $match: { isCancelled: { $ne: true }, financialStatus: { $ne: 'REFUNDED' } } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalPrice' } } },
    ]),
    User.countDocuments({}),
    Product.countDocuments({}),
    Order.countDocuments({}),
    Product.find({ countInStock: { $lt: 5 } }).select('name countInStock').lean(),
  ]);

  const totalRevenue = revenueAgg[0]?.totalRevenue || 0;

  res.json({
    totalRevenue,
    totalUsers,
    totalProducts,
    totalOrders,
    lowStockItems,
  });
});

module.exports = {
  getDashboardStats,
};
