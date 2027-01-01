const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const { protect, admin } = require('../middleware/authMiddleware');

const router = express.Router();

// Configure Cloudinary using environment variables
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const imageFileFilter = (req, file, cb) => {
  if (file.mimetype && file.mimetype.startsWith('image/')) {
    cb(null, true);
  } else {
    cb(new Error('Only valid image files are allowed!'), false);
  }
};

const createUploader = (folder, maxFileSizeBytes) => {
  const storage = new CloudinaryStorage({
    cloudinary,
    params: { folder },
  });

  return multer({
    storage,
    limits: { fileSize: maxFileSizeBytes },
    fileFilter: imageFileFilter,
  });
};

const handleSingleImageUpload = (uploader) => (req, res) => {
  uploader.single('image')(req, res, (err) => {
    if (err) {
      console.error('Upload Error:', err);
      return res.status(400).json({ message: err.message || err.toString() || 'Image upload failed' });
    }

    if (req.file) {
      return res.send(req.file.path);
    }

    return res.status(400).json({ message: 'No image file provided' });
  });
};

const productUpload = createUploader('ecommerce-products', 5 * 1024 * 1024);
const receiptUpload = createUploader('ecommerce-receipts', 2 * 1024 * 1024);

const receiptUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { message: 'Too many receipt uploads from this IP, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// POST /api/upload (Admin catalog & storefront assets)
router.post('/', protect, admin, handleSingleImageUpload(productUpload));

// POST /api/upload/receipt (Customer & guest UPI payment screenshots)
router.post('/receipt', receiptUploadLimiter, handleSingleImageUpload(receiptUpload));

module.exports = router;
