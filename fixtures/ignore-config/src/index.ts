import express from "express";
const app = express();
app.get("/public/docs", (req, res) => res.send("docs"));
app.get("/public/status", (req, res) => res.send("up"));
app.post("/webhook", (req, res) => res.send("ok"));
app.post("/reset-password", (req, res) => res.send("ok"));
export default app;
