const nodemailer = require("nodemailer");

let transporter = null;

// Initialize Transporter if SMTP credentials exist
if (process.env.SMTP_USER && process.env.SMTP_PASS) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: parseInt(process.env.SMTP_PORT || "587", 10),
    secure: process.env.SMTP_PORT === "465",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

// Send Anomaly Alert Email
async function sendAnomalyAlert({
  userEmail,
  projectName,
  targetUrl,
  fusedScore,
  reasons,
  anomalyId,
}) {
  const subject = `🚨 [SWEEYAM ALERT] Critical Anomaly Detected on ${projectName}`;
  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background: #0a0e17; color: #f1f5f9; border-radius: 12px; border: 1px solid #334155;">
      <div style="display: inline-block; padding: 4px 12px; background: rgba(239, 68, 68, 0.2); border: 1px solid #ef4444; border-radius: 9999px; color: #f87171; font-size: 12px; font-weight: bold; text-transform: uppercase;">
        Action Required: Autonomous Code Repair Available
      </div>
      <h2 style="color: #ffffff; margin-top: 16px;">Critical Issue Detected on ${projectName}</h2>
      <p style="color: #94a3b8; font-size: 15px; line-height: 1.5;">
        Our Multi-Modal Observability Engine detected severe runtime anomalies or service degradation on your deployed application.
      </p>

      <div style="background: rgba(18, 26, 43, 0.8); padding: 16px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); margin: 20px 0;">
        <p style="margin: 4px 0; font-size: 14px;"><strong>Target URL:</strong> <a href="${targetUrl}" style="color: #38bdf8;">${targetUrl}</a></p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Anomaly Confidence Score:</strong> <span style="color: #f87171; font-weight: bold;">${fusedScore} / 1.0</span></p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Diagnosis:</strong> <span style="color: #fde047;">${reasons}</span></p>
      </div>

      <div style="text-align: center; margin: 30px 0;">
        <a href="http://localhost:4001" style="background: linear-gradient(135deg, #6366f1, #a855f7); color: #ffffff; padding: 14px 28px; text-decoration: none; font-weight: 600; border-radius: 8px; display: inline-block; box-shadow: 0 4px 15px rgba(99, 102, 241, 0.4);">
          ⚡ Click Here to Correct It with Gemini AI
        </a>
      </div>

      <p style="font-size: 12px; color: #64748b; border-top: 1px solid #1e293b; padding-top: 16px;">
        Sweeyam Autonomous Observability & Self-Healing Platform • Generated at ${new Date().toUTCString()}
      </p>
    </div>
  `;

  if (transporter) {
    try {
      await transporter.sendMail({
        from: process.env.SMTP_FROM || '"Sweeyam Alert Bot" <alerts@sweeyam.io>',
        to: userEmail,
        subject,
        html: htmlContent,
      });
      console.log(`📧 [Email Service] Alert email sent successfully to ${userEmail}`);
      return { sent: true, method: "smtp" };
    } catch (err) {
      console.error(`[Email Service Error] Failed to send email via SMTP:`, err.message);
    }
  }

  // Console Fallback / Simulation
  console.log("================================================================================");
  console.log(`📧 [MOCK EMAIL DISPATCHER] To: ${userEmail}`);
  console.log(`   Subject : ${subject}`);
  console.log(`   Target  : ${targetUrl}`);
  console.log(`   Score   : ${fusedScore}`);
  console.log(`   Reasons : ${reasons}`);
  console.log(`   Action  : Log in to Sweeyam Dashboard & click 'Correct It with AI'`);
  console.log("================================================================================");
  return { sent: true, method: "console_simulation" };
}

module.exports = {
  sendAnomalyAlert,
};
