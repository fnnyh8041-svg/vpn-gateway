
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";

app.use(express.json());

const COUNTRIES = [
  { code: "US", name: "United States", flag: "🇺🇸", region: "North America" },
  { code: "DE", name: "Germany", flag: "🇩🇪", region: "Europe" },
  { code: "GB", name: "United Kingdom", flag: "🇬🇧", region: "Europe" },
  { code: "NL", name: "Netherlands", flag: "🇳🇱", region: "Europe" },
  { code: "JP", name: "Japan", flag: "🇯🇵", region: "Asia-Pacific" },
  { code: "SG", name: "Singapore", flag: "🇸🇬", region: "Asia-Pacific" },
  { code: "CA", name: "Canada", flag: "🇨🇦", region: "North America" },
  { code: "FR", name: "France", flag: "🇫🇷", region: "Europe" },
  { code: "CH", name: "Switzerland", flag: "🇨🇭", region: "Europe" },
  { code: "MD", name: "Moldova", flag: "🇲🇩", region: "Europe" }
];

const COUNTRY_MAP = new Map(COUNTRIES.map(c => [c.code, c]));
const SUPPORTED_CODES = COUNTRIES.map(c => c.code);

const OCTET_BASE = {
  US: [104, 28],
  DE: [185, 220],
  GB: [178, 62],
  NL: [145, 131],
  JP: [153, 127],
  SG: [128, 199],
  CA: [192, 99],
  FR: [163, 172],
  CH: [193, 134],
  MD: [185, 182]
};

const sessions = new Map();
const ipPools = new Map();

function randomOctet(min, max) {
  return crypto.randomInt(min, max + 1);
}

function generateIps(code, count = 10) {
  const [b0, b1] = OCTET_BASE[code];
  const pool = [...(ipPools.get(code) || [])];
  const seen = new Set(pool.map(x => x.ip));

  let attempts = 0;

  while (pool.length < count && attempts < count * 25) {
    attempts++;

    const ip = `${b0}.${b1}.${randomOctet(1,254)}.${randomOctet(1,254)}`;

    if (!seen.has(ip)) {
      seen.add(ip);

      pool.push({
        ip,
        cidr: `${ip}/32`,
        countryCode: code,
        allocatedAt: new Date().toISOString()
      });
    }
  }

  return pool;
}

for (const code of SUPPORTED_CODES) {
  sessions.set(code, {
    countryCode: code,
    exists: false,
    state: "none",
    sessionId: null,
    assignedIp: null,
    message: "No VPN session",
    updatedAt: new Date().toISOString()
  });

  ipPools.set(code, generateIps(code, 10));
}

function requireValidCountry(req, res, next) {
  const code = String(req.query.countryCode || "")
    .trim()
    .toUpperCase();

  if (!COUNTRY_MAP.has(code)) {
    return res.status(400).json({
      error: "Invalid countryCode",
      supportedCodes: SUPPORTED_CODES
    });
  }

  req.countryCode = code;
  next();
}

function applySessionAction(action, code) {
  const current = sessions.get(code);
  const pool = ipPools.get(code) || [];
  const pickedIp =
    current.assignedIp ||
    (pool[0] && pool[0].ip) ||
    null;

  let exists = current.exists;
  let state = current.state;
  let sessionId = current.sessionId;

  if (action === "create") {
    exists = true;
    state = "created";
    sessionId = sessionId ||
      `sess_${code.toLowerCase()}_${crypto.randomBytes(4).toString("hex")}`;
  }

  if (action === "connect") {
    exists = true;
    state = "connected";
    sessionId = sessionId ||
      `sess_${code.toLowerCase()}_${crypto.randomBytes(4).toString("hex")}`;
  }

  if (action === "disconnect") {
    state = "disconnected";
  }

  const updated = {
    countryCode: code,
    country: COUNTRY_MAP.get(code),
    action,
    exists,
    state,
    sessionId,
    assignedIp: pickedIp,
    message: `VPN ${action} successful`,
    updatedAt: new Date().toISOString()
  };

  sessions.set(code, updated);
  return updated;
}

// HEALTH CHECK
app.get("/api/healthz", (req, res) => {
  res.json({
    status: "ok",
    service: "vpn-gateway-manager",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// COUNTRIES
app.get("/api/vpn/countries", (req, res) => {
  res.json({
    count: COUNTRIES.length,
    countries: COUNTRIES
  });
});

// CREATE VPN
app.post("/api/vpn/create", requireValidCountry, (req, res) => {
  res.json(applySessionAction("create", req.countryCode));
});

// CONNECT VPN
app.post("/api/vpn/connect", requireValidCountry, (req, res) => {
  res.json(applySessionAction("connect", req.countryCode));
});

// DISCONNECT VPN
app.post("/api/vpn/disconnect", requireValidCountry, (req, res) => {
  res.json(applySessionAction("disconnect", req.countryCode));
});

// VPN STATUS
app.get("/api/vpn/status", requireValidCountry, (req, res) => {
  const code = req.countryCode;

  res.json({
    ...sessions.get(code),
    country: COUNTRY_MAP.get(code),
    poolSize: ipPools.get(code).length
  });
});

// GENERATE IP ADDRESSES
app.post("/api/vpn/ip", requireValidCountry, (req, res) => {
  const code = req.countryCode;

  const requested = Number(req.query.count || 10);
  const count = Number.isFinite(requested)
    ? Math.max(1, Math.min(100, Math.floor(requested)))
    : 10;

  const pool = generateIps(code, count);
  ipPools.set(code, pool);

  res.json({
    countryCode: code,
    country: COUNTRY_MAP.get(code),
    count: pool.length,
    ips: pool.map(x => x.ip),
    pool
  });
});

// TEST SLEEP API
app.get("/api/vpn/test/sleep", async (req, res) => {
  const raw = Number(req.query.ms ?? 100);

  const ms = Number.isFinite(raw)
    ? Math.max(0, Math.min(10000, Math.floor(raw)))
    : 100;

  await new Promise(resolve => setTimeout(resolve, ms));

  res.json({
    ok: true,
    requestedMs: req.query.ms ?? null,
    sleptMs: ms,
    timestamp: new Date().toISOString()
  });
});

// HTML DASHBOARD
app.get("/", (req, res) => {
  res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">

<title>VPN Gateway Manager</title>

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">

<style>
* { box-sizing:border-box; }

body {
  margin:0;
  background:#0b1020;
  color:#f8fafc;
  font-family:Inter,sans-serif;
}

header {
  padding:22px;
  border-bottom:1px solid #263047;
  display:flex;
  justify-content:space-between;
  align-items:center;
}

h1 { font-size:21px; margin:0; }
.container { max-width:950px; margin:auto; padding:25px 18px; }

.card {
  background:#151e32;
  border:1px solid #293650;
  border-radius:15px;
  padding:22px;
  margin-bottom:20px;
}

h2 { font-size:17px; margin-top:0; }

select,input {
  width:100%;
  background:#0b1325;
  color:white;
  border:1px solid #35445f;
  padding:13px;
  border-radius:9px;
  font-family:inherit;
  margin:10px 0;
}

.buttons {
  display:flex;
  flex-wrap:wrap;
  gap:10px;
  margin-top:15px;
}

button {
  border:0;
  padding:12px 18px;
  border-radius:9px;
  cursor:pointer;
  color:white;
  font-weight:700;
  font-family:inherit;
}

button:disabled { opacity:.5; cursor:wait; }

.create { background:#475569; }
.connect { background:#16a34a; }
.disconnect { background:#dc2626; }
.test { background:#6366f1; }
.ip { background:#0891b2; }

.status {
  display:inline-block;
  padding:7px 12px;
  border-radius:20px;
  background:#334155;
  font-size:12px;
  font-weight:700;
}

.online { background:#14532d; color:#86efac; }
.offline { background:#7f1d1d; color:#fecaca; }

.info {
  display:grid;
  grid-template-columns:repeat(2,1fr);
  gap:12px;
  margin-top:18px;
}

.info div {
  padding:14px;
  background:#0b1325;
  border-radius:9px;
  overflow-wrap:anywhere;
}

.info small {
  display:block;
  color:#94a3b8;
  margin-bottom:8px;
}

#log {
  background:#080d19;
  padding:15px;
  border-radius:9px;
  min-height:65px;
  white-space:pre-wrap;
  overflow-wrap:anywhere;
  color:#93c5fd;
  font-size:12px;
}

footer {
  text-align:center;
  color:#64748b;
  padding:20px;
  font-size:12px;
}

@media(max-width:550px) {
  .info { grid-template-columns:1fr; }
  .buttons button { flex:1 1 40%; }
}
</style>
</head>

<body>

<header>
  <h1>🌐 VPN Gateway Manager</h1>
  <span class="status online">API READY</span>
</header>

<main class="container">

<section class="card">
  <h2>VPN Gateway</h2>

  <label for="country">Select VPN country</label>
  <select id="country"></select>

  <div class="buttons">
    <button class="create" onclick="action('create')">Create</button>
    <button class="connect" onclick="action('connect')">Connect</button>
    <button class="disconnect" onclick="action('disconnect')">Disconnect</button>
  </div>
</section>

<section class="card">
  <h2>Connection Status</h2>

  <span id="status" class="status">NONE</span>

  <div class="info">
    <div>
      <small>Country</small>
      <strong id="countryName">-</strong>
    </div>
    <div>
      <small>Assigned IP</small>
      <strong id="assignedIp">-</strong>
    </div>
    <div>
      <small>Session ID</small>
      <strong id="sessionId">-</strong>
    </div>
    <div>
      <small>Last Updated</small>
      <strong id="updatedAt">-</strong>
    </div>
  </div>

  <div class="buttons">
    <button class="ip" onclick="generateIP()">Generate IP Pool</button>
    <button class="create" onclick="refreshStatus()">Refresh Status</button>
  </div>
</section>

<section class="card">
  <h2>API Sleep Test</h2>
  <p style="color:#94a3b8;font-size:13px">
    Test the response time of the VPN Gateway API.
  </p>

  <label for="sleepMs">Sleep duration (milliseconds)</label>
  <input id="sleepMs" type="number" min="0" max="10000" value="100">

  <button class="test" onclick="testSleep()">Run Sleep Test</button>

  <p id="sleepResult">Waiting for test...</p>
</section>

<section class="card">
  <h2>API Response Log</h2>
  <div id="log">VPN Gateway Manager initialized.</div>
</section>

</main>

<footer>VPN Gateway Manager · Express.js API</footer>

<script>
const $ = id => document.getElementById(id);

async function api(url, method = "GET") {
  const response = await fetch(url, { method });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "API request failed");
  }

  return data;
}

function selectedCountry() {
  return $("country").value;
}

function log(data) {
  $("log").textContent = JSON.stringify(data, null, 2);
}

async function loadCountries() {
  try {
    const data = await api("/api/vpn/countries");

    $("country").innerHTML = data.countries.map(c =>
      '<option value="' + c.code + '">' +
      c.flag + ' ' + c.name + ' (' + c.code + ')' +
      '</option>'
    ).join("");

    await refreshStatus();
  } catch (error) {
    log({ error: error.message });
  }
}

async function action(type) {
  try {
    const code = selectedCountry();

    const data = await api(
      "/api/vpn/" + type + "?countryCode=" + encodeURIComponent(code),
      "POST"
    );

    log(data);
    await refreshStatus();

  } catch (error) {
    log({ error: error.message });
    alert(error.message);
  }
}

async function refreshStatus() {
  try {
    const code = selectedCountry();

    const data = await api(
      "/api/vpn/status?countryCode=" + encodeURIComponent(code)
    );

    $("status").textContent = data.state.toUpperCase();

    $("status").className =
      "status " + (data.state === "connected" ? "online" : "offline");

    $("countryName").textContent = data.country.name;
    $("assignedIp").textContent = data.assignedIp || "-";
    $("sessionId").textContent = data.sessionId || "-";
    $("updatedAt").textContent =
      new Date(data.updatedAt).toLocaleString();

    return data;

  } catch (error) {
    log({ error: error.message });
  }
}

async function generateIP() {
  try {
    const data = await api(
      "/api/vpn/ip?countryCode=" +
      encodeURIComponent(selectedCountry()) +
      "&count=10",
      "POST"
    );

    log(data);
  } catch (error) {
    log({ error: error.message });
  }
}

async function testSleep() {
  try {
    const ms = Math.max(
      0,
      Math.min(10000, Number($("sleepMs").value) || 0)
    );

    $("sleepResult").textContent = "Testing...";

    const start = performance.now();

    const data = await api("/api/vpn/test/sleep?ms=" + ms);

    const elapsed = Math.round(performance.now() - start);

    $("sleepResult").textContent =
      "Requested: " + data.sleptMs +
      " ms | Actual response: " + elapsed + " ms";

    log(data);

  } catch (error) {
    $("sleepResult").textContent = error.message;
  }
}

$("country").addEventListener("change", refreshStatus);

loadCountries();
</script>

</body>
</html>`);
});

// START SERVER
app.listen(PORT, HOST, () => {
  console.log("----------------------------------");
  console.log("VPN Gateway Manager started");
  console.log("Dashboard: http://localhost:" + PORT);
  console.log("Host: " + HOST);
  console.log("Port: " + PORT);
  console.log("----------------------------------");
});
