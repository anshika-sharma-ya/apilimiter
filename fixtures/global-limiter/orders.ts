import { Router } from "express";
const router = Router();
router.post("/", (req, res) => res.send("created"));
export default router;
