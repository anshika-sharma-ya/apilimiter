const express = require("express");
const app = express();
app.use("/auth", require("./routes/auth"));
app.route("/items").get((req, res) => res.send([])).post((req, res) => res.send("added"));
app.listen(3000);
