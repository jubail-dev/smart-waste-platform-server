import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";

const router = express.Router();

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const allowedSignatures = [
  { mime: "image/jpeg", formats: ["jpg", "jpeg"], matches: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  { mime: "image/png", formats: ["png"], matches: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", formats: ["webp"], matches: (buffer) => buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" },
  { mime: "image/gif", formats: ["gif"], matches: (buffer) => ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6)) },
  { mime: "image/bmp", formats: ["bmp"], matches: (buffer) => buffer.toString("ascii", 0, 2) === "BM" },
  { mime: "image/x-ms-bmp", formats: ["bmp"], matches: (buffer) => buffer.toString("ascii", 0, 2) === "BM" },
  { mime: "image/tiff", formats: ["tif", "tiff"], matches: (buffer) => buffer.toString("ascii", 0, 4) === "II*\0" || buffer.toString("ascii", 0, 4) === "MM\0*" },
  { mime: "image/avif", formats: ["avif"], matches: (buffer) => buffer.toString("ascii", 4, 12) === "ftypavif" || buffer.toString("ascii", 4, 12) === "ftypavis" },
];

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
  fileFilter: (req, file, callback) => {
    const supportedImage = allowedSignatures.some((item) => item.mime === file.mimetype);
    if (!supportedImage) {
      return callback(new Error("Supported formats: JPG, PNG, WebP, GIF, BMP, TIFF and AVIF."));
    }
    return callback(null, true);
  },
});

const configureCloudinary = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new Error("Cloudinary environment variables are not configured.");
  }
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
};

const uploadToCloudinary = (file, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `smart-waste-platform/${folder}`,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "avif"],
        transformation: [{ quality: "auto", fetch_format: "auto" }],
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result?.secure_url || !result?.public_id) {
          return reject(new Error("Cloudinary did not return a valid image."));
        }
        return resolve(result);
      }
    );
    stream.end(file.buffer);
  });

const uploadImage = (folder, persistProfile = false) => async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Please select an image to upload." });
    }

    const signature = allowedSignatures.find((item) => item.mime === req.file.mimetype && item.matches(req.file.buffer));
    if (!signature) {
      return res.status(400).json({ success: false, message: "The file content does not match a supported image format." });
    }

    configureCloudinary();
    const result = await uploadToCloudinary(req.file, folder);

    if (persistProfile) {
      const userCollection = mongoose.connection.collection("user");
      const idConditions = [{ _id: req.user.id }];
      if (mongoose.isValidObjectId(req.user.id)) {
        idConditions.unshift({ _id: new mongoose.Types.ObjectId(req.user.id) });
      }
      const userFilter = { $or: idConditions };
      const previousUser = await userCollection.findOne(
        userFilter,
        { projection: { imagePublicId: 1 } }
      );

      const user = await userCollection.findOneAndUpdate(
        userFilter,
        { $set: { image: result.secure_url, imagePublicId: result.public_id, updatedAt: new Date() } },
        { returnDocument: "after", projection: { name: 1, email: 1, image: 1, role: 1 } }
      );

      if (!user) {
        await cloudinary.uploader.destroy(result.public_id);
        return res.status(404).json({ success: false, message: "User profile was not found." });
      }

      const oldPublicId = previousUser?.imagePublicId;
      if (typeof oldPublicId === "string" && oldPublicId && oldPublicId !== result.public_id) {
        try {
          await cloudinary.uploader.destroy(oldPublicId);
        } catch (cleanupError) {
          console.error("Previous profile image cleanup failed:", cleanupError.message);
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: "Image uploaded successfully.",
      data: {
        image: result.secure_url,
        publicId: result.public_id,
        width: result.width,
        height: result.height,
        format: result.format,
        bytes: result.bytes,
      },
    });
  } catch (error) {
    console.error("Image upload error:", error);
    return res.status(500).json({
      success: false,
      message: error.message === "Cloudinary environment variables are not configured."
        ? "Image upload is not configured on the server. Please contact the administrator."
        : "Image upload failed. Please try again.",
    });
  }
};

// Waste category image: Admin only.
router.post(
  "/category-image",
  verifyToken,
  verifyRole("ADMIN"),
  upload.single("image"),
  uploadImage("categories")
);

// Customer and Operator profile image: uploaded image is saved to the signed-in user's account.
router.post(
  "/profile-image",
  verifyToken,
  verifyRole("CUSTOMER", "OPERATOR"),
  upload.single("image"),
  (req, res) => uploadImage("profiles", true)(req, res)
);

// Waste image: Customer only. The returned URL is attached to a collection request.
router.post(
  "/waste-image",
  verifyToken,
  verifyRole("CUSTOMER"),
  upload.single("image"),
  uploadImage("waste")
);

// Collection proof image: Operator only. The returned URL is attached to a collection record.
router.post(
  "/collection-proof",
  verifyToken,
  verifyRole("OPERATOR"),
  upload.single("image"),
  uploadImage("collection-proofs")
);

router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === "LIMIT_FILE_SIZE"
      ? "Image size must not exceed 5 MB."
      : "Please upload one image at a time.";
    return res.status(400).json({ success: false, message });
  }
  if (error) {
    return res.status(400).json({ success: false, message: error.message || "Invalid image upload." });
  }
  return next();
});

export default router;
