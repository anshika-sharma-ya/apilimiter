import express from "express";
const app = express();
app.post("/login", (req, res) => res.send("ok"));
app.get("/users", (req, res) => res.send([]));
app.delete("/users/:id", (req, res) => res.send("gone"));
app.listen(3000);
