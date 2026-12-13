function appointmentCreated(time, number, clinicname, patientName, website, address, pic, link,confirmLink) {
  return `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Appointment Confirmation</title>
    <style>
      body {
        background-color: #1E293B; /* slate-900 */
        color: white;
        font-family: Arial, sans-serif;
        padding: 0;
        margin: 0;
        display: flex;
        justify-content: center;
        align-items: center;
        height: 100vh;
      }
      .container {
        background-color: #ffffff;
        color: #000000;
        border-radius: 8px;
        box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
        padding: 20px;
        max-width: 700px;
        width: 100%;
        text-align: center;
      }
      .header {
        margin-bottom: 40px;
      }
      .logo {
        max-height: 60px;
      }
      .subject {
        font-size: 24px;
        font-weight: bold;
        margin-bottom: 20px;
      }
      .content {
        margin-bottom: 20px;
        text-align: left;
      }
      .footer {
        margin-top: 40px;
        font-size: 14px;
        color: #D1D5DB; /* slate-300 */
      }
      .link {
        color: #FFDB1A; /* gold */
        text-decoration: underline;
      }
      p {
        color: black;
      }
      .button {
        display: inline-block;
        padding: 10px 20px;
        margin: 10px 5px;
        text-decoration: none;
        border-radius: 5px;
      }
      .confirm-button {
        background-color: #28A745; /* green */
        color: white;
      }
      .cancel-button {
        background-color: #DC3545; /* red */
        color: white;
      }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="header">
        <img src="${pic}" alt="${clinicname}" class="logo">
      </div>
  
      <div class="subject">
        Appointment Confirmation - ${clinicname}
      </div>
  
      <div class="content">
        <p>Dear ${patientName},</p>
        <p>Your appointment at ${clinicname} is confirmed for <strong>${time}</strong>. Please complete your intake form before your visit using the following link:</p>
  
        <a href="${link}" class="button" style="background-color:#0F766E;color:#ffffff;">Complete Intake Form</a>

        <p>We look forward to seeing you! Need to confirm, reschedule, cancel, or call us directly?</p>

        <p>Best regards,<br>The ${clinicname} Team</p>

        <div style="margin-top:14px;">
          <a href="${confirmLink}" class="button confirm-button">Confirm Appointment</a>
          <a href="${confirmLink}" class="button" style="background-color:#4F46E5;color:#ffffff;">Reschedule / Cancel</a>
          <a href="tel:3058641373" class="button" style="background-color:#0F172A;color:#ffffff;">📞 Call Office (305-864-1373)</a>
        </div>
      </div>
    </div>
  </body>
  </html>
  
  `;
}

module.exports = {
  appointmentCreated
};
