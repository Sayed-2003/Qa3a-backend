const router = require("express").Router()
const multer = require("multer")
const verifyToken = require("../middleware/verifyToken")
const isAdmin = require("../middleware/isAdmin")
const { cloudinary, isCloudinaryConfigured } = require("../config/cloudinary")

const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return callback(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "image"))
    }
    return callback(null, true)
  },
})

function handleImageUpload(req, res, next) {
  upload.single("image")(req, res, (err) => {
    if (!err) return next()
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "Image must be 5 MB or smaller" })
    }
    return res.status(400).json({ message: "Upload one JPEG, PNG, or WebP image using the image field" })
  })
}

function uploadToCloudinary(file) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "campus-classrooms",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
      },
      (error, result) => error ? reject(error) : resolve(result),
    )
    stream.end(file.buffer)
  })
}

// The returned URL can be supplied as the `image` value when an admin creates
// or updates a classroom.
router.post("/classroom-image", verifyToken, isAdmin, handleImageUpload, async (req, res, next) => {
  try {
    if (!isCloudinaryConfigured()) {
      return res.status(503).json({ message: "Cloudinary is not configured on the server" })
    }
    if (!req.file) return res.status(400).json({ message: "Choose an image to upload" })

    const result = await uploadToCloudinary(req.file)
    return res.status(201).json({ url: result.secure_url, publicId: result.public_id })
  } catch (err) {
    return next(Object.assign(err, { publicMessage: "Failed to upload the image" }))
  }
})

module.exports = router
