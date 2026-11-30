const asyncHandler = require("express-async-handler");
const nodemailer = require("nodemailer");
const QRCode = require('qrcode');
const { appointmentCreated } = require('../Template/Appointments/appointmentcreated');
const { appointmentCancelled } = require('../Template/Appointments/appointmentCancelled');
const { appointmentUpdate } = require('../Template/Appointments/appointmentUpdate');
const { addInstantPatient , addInstantPatientICare } = require('../Template/Patients/addInstantPatient')
const { appointmentComplete} = require('../Template/Appointments/appoitmentComplete');
const { appointmentReminder } = require('../Template/Appointments/appointmentReminder');
const { innovativeGoogleReviewUrl } = require("../constants/global");
const { contactTemplate } = require('../Template/agingBioHack/contact')
const { sendViaBrevoApi } = require('../utils/brevoMailer');

function getClinicMailer(businessMail, appCode, clinicLabel) {
  const label = clinicLabel || process.env.CLINIC_NAME || 'Innovative Medical Wellness';
  const replyTo = process.env.SMTP_REPLY_TO || 'info@innovativemedicalwellness.com';
  if (process.env.BREVO_API_KEY) {
    return {
      transporter: {
        sendMail: (opts) => sendViaBrevoApi({
          to: opts.to,
          subject: opts.subject,
          html: opts.html,
          text: opts.text,
          senderName: label,
          senderEmail: process.env.SMTP_FROM_EMAIL || 'info@innovativemedicalwellness.com',
          replyToEmail: opts.replyTo || replyTo,
          attachments: opts.attachments,
        }),
      },
      from: process.env.SMTP_FROM || `"${label}" <info@innovativemedicalwellness.com>`,
      replyTo,
    };
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const port = Number(process.env.SMTP_PORT || 587);
    return {
      transporter: nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      }),
      from: process.env.SMTP_FROM || `"${label}" <info@innovativemedicalwellness.com>`,
      replyTo,
    };
  }
  const user = businessMail || process.env.NODE_MAILER_USER;
  const pass = appCode || process.env.NODE_MAILER_PASS;
  return {
    transporter: nodemailer.createTransport({
      port: 465,
      host: "smtp.gmail.com",
      service: "Gmail",
      auth: { user, pass },
      secure: true,
    }),
    from: `"${label}" <${user}>`,
    replyTo,
  };
}

const appMail = async (businessMail,appCode,userEmail,time,phone_number,clinicname,patient,website,address,pic,link,apptID) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinicname);

    const confirmLink = `https://www.aimedicalscriber.com/AppointmentConfirmation/${apptID}`
      await transporter.sendMail({
        from,
        replyTo,
        to: userEmail,
        subject: `Your Appointment is Confirmed`,
        html: appointmentCreated(time,phone_number,clinicname,patient,website,address,pic,link,confirmLink),
      });
    

    return true
  } catch (error) {
    return false
  }
}
const appCancel = async (businessMail,appCode,userEmail,time,number,website,clinic,name) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinic);

    await transporter.sendMail({
      from,
      replyTo,
      to: userEmail,
      subject: `Appointment Cancellation`,
      html: appointmentCancelled(time,number,website,clinic,name),
    });

    return true
  } catch (error) {
    return false
  }
}
const appUpdate = async (businessMail,appCode,userEmail,newt,number,website,clinic,name) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinic);

    await transporter.sendMail({
      from,
      replyTo,
      to: userEmail,
      subject: `Appointment Time`,
      html: appointmentUpdate(newt,number,website,clinic,name),
    });

    return true
  } catch (error) {
    return false
  }
}
const addPatient = async (businessMail,appCode,userEmail,link,name,number,clinic,website,address,clinicNumber) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinic);

    
    if(clinic == "Icare" || clinic == "icare" || clinic == "Icare Mobile Medicine")
    {
      await transporter.sendMail({
        from,
        replyTo,
        to: userEmail,
        subject: `Welcome to ${clinic}`,
        html: addInstantPatientICare(link,name,clinic,number,website,address,clinicNumber),
      });

    }else
    {
      await transporter.sendMail({
        from,
        replyTo,
        to: userEmail,
        subject: `Welcome to ${clinic}`,
        html: addInstantPatient(link,name,number,clinic,website,address,clinicNumber),
      });
    }

    return true
  } catch (error) {
    return false
  }
}
const onComplete = async (businessMail,appCode,userEmail,number, clinicname, patientName, website, address, pic) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinicname);

    let googleUrl = ""
    if(businessMail == "drjeffreydraesel@gmail.com" || /innovative/i.test(String(clinicname || '')))
    {
      googleUrl = innovativeGoogleReviewUrl
    }
    await transporter.sendMail({
      from,
      replyTo,
      to: userEmail,
      subject: `Thank you for Visiting  ${clinicname}`,
      html: appointmentComplete(number, clinicname, patientName, website, address, pic, googleUrl),
    });

    return true
  } catch (error) {
    return false
  }
}
const sendQrCodeToPatient = async (businessMail, appCode, link, userEmail) => {
  try {
    const qrCodeDataUrl = await QRCode.toDataURL(link);

    // Convert the Data URL to a buffer
    const base64Data = qrCodeDataUrl.replace(/^data:image\/png;base64,/, "");
    const imageBuffer = Buffer.from(base64Data, 'base64');

    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode);

    await transporter.sendMail({
      from,
      replyTo,
      to: userEmail,
      subject: `Your QR Code`,
      html: `<h1>Your QR Code</h1><p>Here is your QR Code:</p><img src="cid:qrcode" alt="QR Code" />`,
      attachments: [
        {
          filename: 'qrcode.png',
          content: imageBuffer,
          cid: 'qrcode', // same as the cid in the <img> tag
        },
      ],
    });

    console.log('QR code sent successfully to:', userEmail);
    return true;
  } catch (error) {
    console.error('Error sending email:', error);
    return false;
  }
};

const sendPatientDocumentToDoctor = async (buffer, doctorMail) => {
    try {
        const transporter = nodemailer.createTransport({
            port: 465,
            host: "smtp.gmail.com",
            service: "Gmail",
            auth: {
                user: process.env.NODE_MAILER_USER,
                pass: process.env.NODE_MAILER_PASS,
            },
            secure: true,
        });

        await transporter.sendMail({
            from: process.env.NODE_MAILER_USER,
            to: doctorMail,
            subject: `Patient VoiceIntake Document`,
            text: "Attached is the requested patient document.",
            attachments: [
                {
                    filename: "patient_document.docx",
                    content: buffer
                }
            ]
        });

        console.log('Email sent');
        return true;
    } catch (error) {
        console.error('Error sending email:', error);
        return false;
    }
};

const agingBioHack = asyncHandler(async(req,res)=>{
  try {
     const { name , email, phone , subject,message} = req.body
      const transporter = nodemailer.createTransport({
          port: 465,
          host: "smtp.gmail.com",
          service: "Gmail",
          auth: {
              user: process.env.AGING_BIOHACK_EMAIL || "sportsrecoverypro@gmail.com",
              pass: process.env.AGING_BIOHACK_PASS || "rhea hhfs nlci ldss",
          },
          secure: true,
      });

     
      await transporter.sendMail({
          from: "sportsrecoverypro@gmail.com",
          to: "sportsrecoverypro@gmail.com",
          subject: `Aging BioHack Contact Form`,
          html: contactTemplate(name , email, phone , subject,message),
      });

      console.log('Email sent');
      return res.send(true);
  } catch (error) {
      console.error('Error sending email:', error);
      return res.send(false);
  }
})


const sendInpectionDocumentToDoctor = async (buffer) => {
  try {
      const transporter = nodemailer.createTransport({
          port: 465,
          host: "smtp.gmail.com",
          service: "Gmail",
          auth: {
              user: process.env.INSPECTION_EMAIL || "alihamzanasir0306@gmail.com",
              pass: process.env.INSPECTION_PASS || "rvxk igwu dmxd ecwj",
          },
          secure: true,
      });

      await transporter.sendMail({
          from: process.env.NODE_MAILER_USER,
          to: "SCRInspect@seacoastrentals.com",
          subject: `Inspection Form Document`,
          text: "Attached is the requested patient document.",
          attachments: [
              {
                  filename: "inspection_document.docx",
                  content: buffer
              }
          ]
      });

      console.log('Email sent');
      return true;
  } catch (error) {
      console.error('Error sending email:', error);
      return false;
  }
};





const appointmentReminderMail = async (businessMail, appCode, userEmail, time, patient, clinicname, confirmLink) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode, clinicname);
    await transporter.sendMail({
      from,
      replyTo,
      to: userEmail,
      subject: `Appointment Reminder — ${time}`,
      html: appointmentReminder(time, patient, clinicname, confirmLink),
    });
    return true
  } catch (error) {
    console.error('appointmentReminderMail error:', error.message)
    return false
  }
}

const clinicAlertMail = async (businessMail, appCode, to, subject, text) => {
  try {
    const { transporter, from, replyTo } = getClinicMailer(businessMail, appCode);
    await transporter.sendMail({ from, replyTo, to, subject, text });
    return true
  } catch (error) {
    console.error('clinicAlertMail error:', error.message)
    return false
  }
}




module.exports = {
    appMail,
    appCancel,
    appUpdate,
    addPatient,
    onComplete,
    sendQrCodeToPatient,
    sendPatientDocumentToDoctor,
    agingBioHack,
    sendInpectionDocumentToDoctor,
    appointmentReminderMail,
    clinicAlertMail
};
