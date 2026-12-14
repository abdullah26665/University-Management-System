const { open, seed } = require("./src/db");
const { createApp } = require("./src/app");

if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) console.warn("WARNING: set JWT_SECRET in production.");
const db = open();
seed(db);
const port = process.env.PORT || 3000;
createApp(db).listen(port, () => console.log(`University Management System running on http://localhost:${port}`));
