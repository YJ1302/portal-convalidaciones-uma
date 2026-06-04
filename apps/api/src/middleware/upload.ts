import multer from "multer";
import path from "path";
import fs from "fs";
import { nanoid } from "nanoid";

const UPLOAD_ROOT = path.join(process.cwd(), "uploads");
const MAX_SIZE = 15 * 1024 * 1024; // 15 MB
const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
]);

export const upload = multer({
  storage: multer.diskStorage({
    destination(req, _file, cb) {
      const requestId = req.params.id ?? "unknown";
      const dir = path.join(UPLOAD_ROOT, requestId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname);
      cb(null, `${nanoid(10)}${ext}`);
    },
  }),
  limits: { fileSize: MAX_SIZE },
  fileFilter(_req, file, cb) {
    if (ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type not allowed: ${file.mimetype}`));
    }
  },
});

export { UPLOAD_ROOT };
