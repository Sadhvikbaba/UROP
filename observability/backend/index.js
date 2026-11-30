const express = require("express");
const fs = require("fs-extra");
const path = require("path");

const app = express();
app.use(express.json());

const TARGET_FILE = path.join(__dirname, "targets", "targets.json");

// Init file if not exists
fs.ensureFileSync(TARGET_FILE);
if (!fs.readFileSync(TARGET_FILE).length) {
  fs.writeJsonSync(TARGET_FILE, []);
}

app.post("/add-url", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: "URL required" });

  const data = await fs.readJson(TARGET_FILE);

  data.push({
    targets: [url],
    labels: {
      job: "blackbox",
      instance: url
    }
  });

  await fs.writeJson(TARGET_FILE, data, { spaces: 2 });

  res.json({ success: true, url });
});

app.listen(4000, () =>
  console.log("Backend running on http://localhost:4000")
);
