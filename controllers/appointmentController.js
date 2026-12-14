const asyncHandler = require("express-async-handler");
const Appointment = require('../models/Appointment')
const Patient = require('../models/Patients')
const User = require('../models/User')
const {appMail,appCancel,appUpdate,onComplete,appointmentReminderMail,clinicAlertMail} = require('./mailController')
const { sendMessage } = require('../controllers/Twilio/twilio'); 
const { getTodayDateInTimeZone } = require('../Helper/getLocalDates');
const { syncVisitCount } = require("../Helper/visitCounter");

function getOriginalAndReminderDates(originalDateString) {
    // Parse the original date
    const originalDate = new Date(originalDateString);
  
    // Create a new Date object for the reminder date
    const reminderDate = new Date(originalDate);
  
    // Subtract 1 hour from the reminder date
    reminderDate.setHours(originalDate.getHours() - 1);
  
    // Format the reminder date as needed (optional)
    const formattedReminderDate = reminderDate.toISOString(); // '2024-09-02T04:15:04.000Z'
  
    // Return the original date and the reminder date
    return {
      originalDate: originalDate,
      reminderDate: reminderDate,
      formattedReminderDate: formattedReminderDate
    };
}

function formatDateString(dateString) {
    // Parse the input date string
    const date = new Date(dateString);
  
    // Extract the components of the date
    const dayOfWeek = date.toString().split(' ')[0]; // e.g., "Tue"
    const month = date.toString().split(' ')[1];     // e.g., "Sep"
    const day = date.getDate();                      // e.g., 3
    const year = date.getFullYear();                 // e.g., 2024
    
    // Convert hours to 12-hour format
    let hours = date.getHours();
    const minutes = date.getMinutes().toString().padStart(2, '0'); // e.g., 00
    const seconds = date.getSeconds().toString().padStart(2, '0'); // e.g., 00
  
    const amOrPm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12; // Convert '0' hour to '12'
  
    // Format the date string as desired
    const formattedDate = `${dayOfWeek} ${month} ${day.toString().padStart(2, '0')} ${year} ${hours}:${minutes} ${amOrPm}`;
  
    return formattedDate;
}
function userInpuDateintoReadableFormat(dateTime,userTimeZone)
{
    // Appointments store clinic-local naive strings ("YYYY-MM-DD hh:mm AM/PM").
    // Re-formatting them via the server clock (UTC) shifted them by the TZ offset
    // in patient notifications; when the input already is that readable format, pass it through.
    if (typeof dateTime === 'string' && /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}\s*(AM|PM)$/i.test(dateTime.trim())) {
        return dateTime.trim();
    }
    const formattedDate = new Date(dateTime).toLocaleString('en-US', {
        timeZone: userTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      
      // Modify the output to match the format YYYY-MM-DD HH:MM AM/PM
      const [date, time] = formattedDate.split(', ');
      const [month, day, year] = date.split('/');
      return `${year}-${month}-${day} ${time}`;
}
const createAppointment = asyncHandler(async (req,res)=>{
  
let { patientID , time ,number,clinicname,businessMail,
        appCode,website,address,pic,
        smsChecked,emailChecked,userTimezone
 } = req.body;
    if (!patientID) {
        // mongoose strips undefined filter keys -> findOne({_id:undefined}) would match the FIRST patient
        return res.json({ success:false, msg: 'Please select a patient before scheduling.' });
    }
    if (!time || !String(time).trim()) {
        return res.json({ success:false, msg: 'Please select a date and time for the appointment.' });
    }
    const parsedTime = new Date(time);
    if (isNaN(parsedTime.getTime())) {
        return res.json({ success:false, msg: 'Invalid appointment date/time format. Please pick a valid date and time.' });
    }
    const tz = userTimezone || 'America/New_York';
    let patientInfo;
    let link;
    let msg = "";
    let newAppointment;
 try
 {  
        patientInfo = await Patient.findOne({_id:patientID})
        if(!patientInfo)
        {
            return res.json({success:false,msg:"Selected patient was not found. Please refresh and try again."});
        }

        if(!patientInfo.email){
            emailChecked = false;
        }

        if(!patientInfo.phoneNumber){
            smsChecked   = false; 
        }

        // Duplicate guard: check if appointment already exists for this patient today
        const formattedTime = userInpuDateintoReadableFormat(time, tz);
        const todayPrefix = formattedTime ? formattedTime.toString().slice(0, 10) : new Date().toISOString().slice(0, 10);
        const existingToday = await Appointment.findOne({
            patientID,
            doctorID: req.user,
            time: { $regex: `^${todayPrefix}`, $options: 'i' }
        });
        if(existingToday){
            return res.json({success:true, msg:"Appointment already exists for this date", appointment: existingToday});
        }
    
        newAppointment = await Appointment.create({
            patientID,
            doctorID:req.user,
            email:patientInfo.email || 'N/A',
            name:patientInfo.fullName,
            reminder:getOriginalAndReminderDates(time).reminderDate,
            time:formattedTime,
            userTimezone: tz
        })

        const doctorDetails = await User.findOne({_id:req.user})
        link = `https://www.aimedicalscriber.com/updatePatient/${patientID}`
        if(doctorDetails && doctorDetails.email === "kmcneal@awclinics.com"){
            link = `https://www.aimedicalscriber.com/americare`
        }

        const confirmLink = `https://www.aimedicalscriber.com/AppointmentConfirmation/${newAppointment._id}`
        if(clinicname == "Icare" || clinicname == "icare" || clinicname == "Icare Mobile Medicine")
        {
             msg = `Hi ${patientInfo.fullName},\n\nYour appointment is confirmed for ${newAppointment.time}.\n\nPlease complete the intake form ahead of time using this link: ${link}.\n\nThe form is voice-to-text enabled and works on both your phone and computer.\n\nCall us at ${number} if you need to reschedule.\n\nAddress: ${address}\nVisit us at: ${website}\nTo opt out, reply STOP.\nConfirm your appointment using this -> link\n${confirmLink} `;

        }else{
             msg = `Hi ${patientInfo.fullName},\nYour appointment is confirmed for ${newAppointment.time}.\nTo make your visit smoother, if you haven't filled out the intake form, please complete it in advance using this link: ${link}.\nThe form supports multiple languages and allows you to use voice-to-text technology to fill it out using your voice. You can complete it from your phone or computer.\nAddress: ${address}\nVisit us at: ${website}\nCall: ${number}\n\nIf you need to reschedule.\nTo opt-out, reply STOP.\nConfirm your appointment using this -> link\n${confirmLink}`;
        }

        if (smsChecked && patientInfo.phoneNumber) {
            Promise.resolve(sendMessage(msg, patientInfo.phoneNumber)).catch(err => {
                console.error('[createAppointment] sms failed:', err && err.message ? err.message : err);
            });
        }

        if (emailChecked && patientInfo.email) {
            try {
                const useDefaultMailer = !businessMail || !appCode;
                Promise.resolve(
                    appMail(
                        useDefaultMailer ? process.env.NODE_MAILER_USER : businessMail,
                        useDefaultMailer ? process.env.NODE_MAILER_PASS : appCode,
                        patientInfo.email,
                        newAppointment.time,
                        number,
                        clinicname,
                        patientInfo.fullName,
                        website,
                        address,
                        pic,
                        link,
                        newAppointment._id
                    )
                ).catch(err => {
                    console.error('[createAppointment] email failed:', err && err.message ? err.message : err);
                });
            } catch (mailErr) {
                console.error('[createAppointment] email dispatch error:', mailErr && mailErr.message ? mailErr.message : mailErr);
            }
        }

        return res.json({success:true,msg:"Appointment scheduled", appointment: newAppointment});
    }catch(e)
    {
        console.error('[createAppointment] error:', e && e.message ? e.message : e);
        const detail = e && e.name === 'CastError'
            ? 'Invalid patient selection. Please re-select the patient and try again.'
            : 'Facing issues scheduling appointment. Please check patient, date, and time and try again.';
        return res.json({success:false,msg:detail});
    }
})
const getbyDateAppointment = asyncHandler(async (req,res)=>{
    try{

        let { date } = req.body
        
        date = date.slice(0,10)
        const status = ['Scheduled','Pending','Complete']; 
        const query = {
            doctorID:req.user,
            status: { $in: status }, // Correctly using $in for the status field
            time: { $regex: `^${date}`, $options: 'i' } // Regex to match the start of the time string (case-insensitive)
          };
        const results = await Appointment.find(query)

        return res.json({appointments:results,success:true})

    }catch(e)
    {
        return res.json({success:false,msg:"Failed to fetch appointments"})
    }
})
const delAppointment = asyncHandler(async(req,res)=>{
    const { appId } = req.body
    if (!appId) {
        // mongoose strips undefined filter keys -> deleteOne({_id:undefined}) would delete the FIRST appointment
        return res.json({success:false, error: 'appId is required'})
    }
   try{
    await Appointment.deleteOne({_id:appId});
    return res.json({success:true})
   }catch(e){
    return res.json({success:false})
   }
})

const editAppTime = asyncHandler(async(req,res)=>{
    const { appId , time , number,businessMail,userTimezone,
        appCode,website,clinic,sendMail  } = req.body

    if (!appId || !time) {
        return res.status(400).json({ success:false, error: 'appId and time are required' });
    }
    if (isNaN(new Date(time).getTime())) {
        return res.status(400).json({ success:false, error: 'invalid time' });
    }

    let appt;
    try {
        appt = await Appointment.findOne({_id:appId});
        if (!appt) {
            return res.status(404).json({ success:false, error: 'appointment not found' });
        }
        // moved appointment: old reminder flags are stale -> reset so reminders re-fire for the new time; confirmation applied to the old time
        await Appointment.updateOne({_id:appId},{ $set: { createdAt: new Date(time), time, reminder: getOriginalAndReminderDates(time).reminderDate,
            reminder24hSentAt: null, reminder2hSentAt: null, confirmation_status: 'none', confirmed_at: null } });
    } catch(e) {
        console.error('editAppTime db error:', e.message);
        return res.status(500).json({ success:false, error: 'update failed' }); // no notify on failure
    }

    // Notify patient only after a confirmed successful update.
    // Notify only on confirmed success. Channel failures never fail the request.
    const notified = { email: 'skipped', sms: 'skipped' };
    const patientInfo = appt.patientID
        ? await Patient.findOne({_id: appt.patientID}).select('email phoneNumber fullName').catch(() => null)
        : null;
    const formattedTime = userInpuDateintoReadableFormat(time, userTimezone);
    const clinicName = clinic || 'the clinic';

    const emailTo = appt.email || patientInfo?.email;
    if (emailTo && sendMail) {
        try {
            if(businessMail === "" || appCode === "" || !businessMail || !appCode) {
                await appUpdate(process.env.NODE_MAILER_USER, process.env.NODE_MAILER_PASS, emailTo, formattedTime, number, website, clinicName, appt.name);
            } else {
                await appUpdate(businessMail, appCode, emailTo, formattedTime, number, website, clinicName, appt.name);
            }
            notified.email = 'sent';
        } catch (e) {
            console.error('editAppTime email notify failed:', e.message);
            notified.email = 'failed';
        }
    }

    const phoneTo = appt.number || patientInfo?.phoneNumber;
    if (phoneTo) {
        try {
            const msg = `Your appointment at ${clinicName} has been rescheduled to ${formattedTime}. Please call ${number || 'the office'} if you have questions. Reply STOP to opt out.`;
            await sendMessage(msg, phoneTo);
            notified.sms = 'sent';
        } catch (e) {
            console.error('editAppTime sms notify failed:', e.message);
            notified.sms = 'failed';
        }
    }

    return res.json({ success:true, notified });
})

const calenderDates = asyncHandler(async(req,res)=>{
    const { _id} = req.body
    try{
        const status = ['Scheduled','Pending']; 
        const appts = await Appointment.find({
            doctorID: _id,
            status: { $in: status } 
        })
        .select('time name status') // Select fields for individual event display
        .exec();

        // console.log(appts) 
        return res.json({response:true,appointments:appts})
    }
    catch(e)
    {
        return res.json({response:false})
    }

})

const changeStatus = asyncHandler(async(req,res)=>{

    const { appId , status ,sendMsg , sendMail } = req.body;
    if (!appId || !status) {
        // mongoose strips undefined filter keys -> updateOne({_id:undefined}) would update the FIRST appointment
        return res.status(400).json({response:false, error: 'appId and status are required'});
    }
    const notified = { email: 'skipped', sms: 'skipped' };
    try{
        const updated = await Appointment.updateOne({_id:appId},{status});
        if (updated.matchedCount === 0) {
            return res.status(404).json({response:false, error: 'appointment not found'});
        }

        // Increment patient visit count when appointment is completed
        if (status === "Complete") {
            const appt = await Appointment.findOne({_id: appId});
            if (appt && appt.patientID) {
                await syncVisitCount(appt.patientID);
            }
        }
    }
    catch(e)
    {
        console.error('changeStatus db error:', e.message);
        return res.status(500).json({response:false, error: 'update failed'}); // no notify on failure
    }

    // Notify only on confirmed success. Parentheses fix: was (Complete && sendMsg) || sendMail,
    // which emailed "thanks for visiting" on EVERY status change whenever sendMail was set.
    {
        if((status==="Complete" && (sendMsg || sendMail)) || (status==="Cancelled" && sendMail))
        {
            const {businessMail, appCode, clinicName , address , website , number ,pic} = req.body 
            const appt = await Appointment.findOne({_id:appId})
            if (!appt || !appt.patientID) return res.json({response:true, notified});
            const patientInfo = await Patient.findOne({_id:appt.patientID})
            if (!patientInfo) return res.json({response:true, notified});
            
            // const msg = `Thank you, ${paienInfo.fullName}, for visiting us today! We’d love to hear about your experience.Please leave us a review on Google under ${clinicName}. Address: ${address}.Visit us at ${website}. Call ${number}. To opt-out, reply STOP. `
            if(sendMsg){

                let msg =""
                if(clinicName == "Icare" || clinicName == "icare" || clinicName == "Icare Mobile Medicine")
                {
                    msg = `Thank you, ${patientInfo.fullName}, for visiting ${clinicName}!\n\nWe’d love to hear your feedback.\n\nPlease leave us a review on Google under "${clinicName}".\n\nCall ${number} for any follow-ups.\n\nAddress: ${address}\nVisit us at: ${website}\nTo opt out, reply STOP.`;

                }else{

                    msg = `Thank you, ${patientInfo.fullName}, for visiting us today!\nWe’d love to hear about your experience.\nPlease leave us a review on Google under ${clinicName}.\nAddress: ${address}.\nVisit us at ${website}.\nCall ${number}.\nTo opt-out, reply STOP.`;
                }

                sendMessage(msg,patientInfo.phoneNumber).catch(e => { console.error('changeStatus sms failed:', e.message); notified.sms = 'failed'; });
            }

            if(sendMail)
            {
                if(businessMail=="" || appCode == "")
                {
                    onComplete(process.env.NODE_MAILER_USER,process.env.NODE_MAILER_PASS,patientInfo.email,number,clinicName,patientInfo.fullName,website,address,pic)
                }else{
                    onComplete(businessMail,appCode,patientInfo.email,number,clinicName,patientInfo.fullName,website,address,pic)
                }
            }

        }
        else if(status=="Cancelled" &&  sendMail){
            const {businessMail, appCode, clinicName  , website , number } = req.body 
            const appt = await Appointment.findOne({_id:appId})
            const patientInfo = await Patient.findOne({_id:appt.patientID})
            if(businessMail=="" || appCode == "")
            {
                await appCancel(process.env.NODE_MAILER_USER,process.env.NODE_MAILER_PASS,patientInfo.email,formatDateString(appt.time),number,website,clinicName,patientInfo.fullName)
            }else{
                await appCancel(businessMail,appCode,patientInfo.email,formatDateString(appt.time),number,website,clinicName,patientInfo.fullName)
            }
        }
        return res.json({response:true, notified});
    }

})

const filterAppointments = asyncHandler(async (req, res) => {
    try {
        const { name, email, status, time,} = req.body;

        // Create a filter object to build dynamic query conditions
        let filter = { doctorID: req.user };

        // Conditionally add other filters based on input
        if (status && status!='All') {
            filter.status = status;
        }
        if (name) {
            filter['name'] = { $regex: `^${name}`, $options: 'i' };  // Start of string match for name
        }
        if (email) {
            filter['email'] = { $regex: `^${email}`, $options: 'i' };  // Start of string match for email
        }
        if (time) {
            filter.time = { $regex: `^${time}`, $options: 'i' };
        }

        // Fetch appointments based on the constructed filter
        const appts = await Appointment.find(filter).sort({ createdAt: -1 }).limit(10);

        return res.json({ response: true, appointments: appts });
    } catch (e) {
        return res.json({ response: false, error: e.message });
    }
});

const userResponseFromEmail = asyncHandler(async (req,res)=>{
    try{
        // console.log(req.method)
    if(req.method=='GET')
    {
            const { appId } = req.query
            const isDoneConfirmation = await Appointment.findOne({_id:appId,status:"Pending"})
            if(isDoneConfirmation) {
                return res.send(true)
            }
            else{
                return res.send(false)
            } 
            
    }else{

            const { appId ,  status, rescheduleRequested, note } = req.body
            if (!appId) return res.send(false)

            const { notifyClinicAppointmentEvent } = require('../utils/clinicNotifier');
            const User = require('../models/User');

            if (rescheduleRequested) {
                const appt = await Appointment.findOne({_id:appId})
                if (!appt) return res.send(false)
                await Appointment.updateOne({_id:appId},{ $set:{ rescheduleRequested:true, rescheduleRequestedAt:new Date(), confirmation_status:'rescheduled', confirmed_at:new Date() } })
                try {
                    const [patientInfo, docInfo] = await Promise.all([
                        appt.patientID ? Patient.findOne({_id:appt.patientID}).select('fullName phoneNumber').catch(()=>null) : null,
                        appt.doctorID ? User.findOne({_id:appt.doctorID}).select('notificationPhones phone_number').catch(()=>null) : null
                    ]);
                    const who = (patientInfo && patientInfo.fullName) || appt.name || 'A patient'
                    const phone = (patientInfo && patientInfo.phoneNumber) || ''
                    await notifyClinicAppointmentEvent({
                        eventType: 'reschedule',
                        patientName: who,
                        phone,
                        apptTime: appt.time,
                        patientId: appt.patientID,
                        apptId: appId,
                        note: note ? String(note).slice(0, 300) : '',
                        clinicNotificationPhones: (docInfo && docInfo.notificationPhones) || []
                    });
                } catch(e) { console.error('reschedule alert failed:', e.message) }
                return res.json({response:true, msg:'Reschedule requested'})
            }

            // patient confirm (page posts status 'Scheduled') / cancel ('Cancelled') from the email/text link
            const confirmPatch = status === 'Scheduled'
                ? { confirmation_status: 'confirmed', confirmed_at: new Date() }
                : (status === 'Cancelled' ? { confirmation_status: 'cancelled' } : {});
            const appt = await Appointment.findOneAndUpdate({ _id: appId }, { $set: { status, ...confirmPatch } }, { new: true }).catch(() => null);
            try {
                if (appt && (status === 'Scheduled' || status === 'Cancelled')) {
                    const [patientInfo, docInfo] = await Promise.all([
                        appt.patientID ? Patient.findOne({_id:appt.patientID}).select('fullName phoneNumber').catch(()=>null) : null,
                        appt.doctorID ? User.findOne({_id:appt.doctorID}).select('notificationPhones phone_number').catch(()=>null) : null
                    ]);
                    await notifyClinicAppointmentEvent({
                        eventType: status === 'Scheduled' ? 'confirmed' : 'cancelled',
                        patientName: (patientInfo && patientInfo.fullName) || appt.name || 'A patient',
                        phone: (patientInfo && patientInfo.phoneNumber) || '',
                        apptTime: appt.time,
                        patientId: appt.patientID,
                        apptId: appId,
                        clinicNotificationPhones: (docInfo && docInfo.notificationPhones) || []
                    });
                }
            } catch (e) { console.error('confirm/cancel alert failed:', e.message); }
            return res.send(true)
            
        
    }
    }catch(e){
        // console.log('user request failed')
        return res.send(false)
    }

})

const appointmentReport = asyncHandler(async (req, res) => {
    let report;
    try {
      const [Scheduled, Cancelled, Complete, Pending] = await Promise.all([
        Appointment.find({ doctorID: req.user, status: 'Scheduled' }).countDocuments(),
        Appointment.find({ doctorID: req.user, status: 'Cancelled' }).countDocuments(),
        Appointment.find({ doctorID: req.user, status: 'Complete' }).countDocuments(),
        Appointment.find({ doctorID: req.user, status: 'Pending' }).countDocuments()
      ]);
  
      console.log(Scheduled, Cancelled, Complete, Pending);
      
      const All = Scheduled + Cancelled + Complete + Pending;
      report = { Scheduled, Cancelled, Complete, Pending, All };
      return res.json({ response: true, report });
    } catch (e) {
      report = { Scheduled: 0, Cancelled: 0, Complete: 0, Pending: 0, All: 0 };
      return res.json({ response: false, report });
    }
});

const allAppointments = asyncHandler(async(req,res)=>{
    let appointments = []
    try {
        const { status , userTimeZone } = req.query
        // Admins see ALL appointments; doctors see only their own
        const User = require('../models/User');

        const caller = await User.findById(req.user).select('admin').lean();
        const apptQuery = caller && caller.admin ? {} : { doctorID: req.user };
        if(status == 'All')
        {
            appointments = await Appointment.find(apptQuery).sort({ createdAt: -1 }).select('status email name time patientID confirmation_status')
        }else if(status == 'Today') {

            appointments = await Appointment.find({...apptQuery, time: { $regex: `^${getTodayDateInTimeZone(userTimeZone)}` } // Match 'time' field starting with YYYY-MM-DD
              }).sort({ createdAt: -1 }).select('status email name time patientID confirmation_status');
        }else{
             appointments = await Appointment.find({...apptQuery, status:status}).sort({ createdAt: -1 }).select('status email name time patientID confirmation_status')

        }
        return res.json({ response: true, appointments });
      } catch (e) {
        return res.json({ response: false, appointments });
      }
})


  


/* ================= Appointment reminders (24h + 2h before, clinic timezone) =================
   Fired by VPS cron: GET /api/get/triggerAppointmentReminders every 15 min.
   - 24h stage: fires when 24h10m >= time-to-appt > 2h30m  (catch-up safe)
   - 2h  stage: fires when 2h30m >= time-to-appt > 15m
   Stage flags reminder24hSentAt / reminder2hSentAt prevent duplicates.
   Message contains a confirm / cancel / reschedule link (AppointmentConfirmation page).
   ?dryRun=1 reports what WOULD be sent without sending or flagging. */

const CLINIC_TZ = process.env.CLINIC_TZ || 'America/New_York';
const CLINIC_NAME = process.env.CLINIC_NAME || 'Innovative Medical Wellness';

function toE164(n) {
    const d = String(n||'').replace(/\D/g,'');
    if (d.length === 10) return '+1' + d;
    if (d.length === 11 && d[0] === '1') return '+' + d;
    return String(n||'');
}

function nowPartsInTZ(tz) {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false });
    const p = {};
    fmt.formatToParts(new Date()).forEach(x => { if (x.type !== 'literal') p[x.type] = x.value; });
    return { y:+p.year, m:+p.month, d:+p.day, h:(+p.hour) % 24, mi:+p.minute };
}

function parseApptWallClock(timeStr) {
    // stored format: "YYYY-MM-DD hh:mm AM/PM" — wall clock in the clinic timezone
    const m = String(timeStr||'').match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return null;
    let h = +m[4];
    const ap = (m[6]||'').toUpperCase();
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return Date.UTC(+m[1], +m[2]-1, +m[3], h, +m[5]);
}

const triggerAppointmentReminders = asyncHandler(async (req, res) => {
    const dryRun = String(req.query.dryRun) === '1';
    const nowP = nowPartsInTZ(CLINIC_TZ);
    const nowMs = Date.UTC(nowP.y, nowP.m - 1, nowP.d, nowP.h, nowP.mi);
    const outcomes = [];
    try {
        const start = new Date(nowMs - 12 * 3600e3).toISOString().slice(0, 10); // string >= today (lexicographic on YYYY-MM-DD)
        const appts = await Appointment.find({
            status: { $in: ['Pending', 'Scheduled'] },
            time: { $gte: start }
        });
        for (const a of appts) {
            const ms = parseApptWallClock(a.time);
            if (!ms) continue;
            const diffMin = Math.round((ms - nowMs) / 60000);
            if (diffMin <= 0) continue; // past appointment
            let stage = null;
            if (diffMin <= 1450 && diffMin > 150 && !a.reminder24hSentAt) stage = '24h';
            else if (diffMin <= 150 && diffMin > 15 && !a.reminder2hSentAt) stage = '2h';
            if (!stage) continue;

            const confirmLink = `https://www.aimedicalscriber.com/AppointmentConfirmation/${a._id}`;
            const patient = a.patientID ? await Patient.findOne({ _id: a.patientID }).select('fullName phoneNumber email').catch(() => null) : null;
            const name = (patient && patient.fullName) || a.name || 'there';
            const phone = patient && patient.phoneNumber;
            const rawEmail = String(a.email || (patient && patient.email) || '').trim();
            const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : '';
            const outcome = { id: String(a._id), stage, when: a.time, sms: 'no-contact', email: 'no-contact' };
            if (dryRun) {
                outcome.sms = phone ? 'WOULD SEND' : 'no-phone';
                outcome.email = email ? 'WOULD SEND' : 'no-email';
            } else {
                const smsMsg = `Reminder: your appointment at ${CLINIC_NAME} is on ${a.time}.\nConfirm, cancel or reschedule here: ${confirmLink}\nCall 305-864-1373 with any questions. Reply STOP to opt out.`;
                if (phone) {
                    try {
                        const ok = await sendMessage(smsMsg, toE164(phone));
                        outcome.sms = ok === false ? 'failed' : 'sent';
                    } catch (e) { outcome.sms = 'failed'; console.error('reminder sms failed:', e.message); }
                }
                if (email) {
                    try {
                        const ok = await appointmentReminderMail(process.env.NODE_MAILER_USER, process.env.NODE_MAILER_PASS, email, a.time, name, CLINIC_NAME, confirmLink);
                        outcome.email = ok === false ? 'failed' : 'sent';
                    } catch (e) { outcome.email = 'failed'; console.error('reminder email failed:', e.message); }
                }
                // flag even if a channel failed — better a missed retry than repeat spam; endpoint logs make failures visible
                await Appointment.updateOne({ _id: a._id }, { $set: stage === '24h' ? { reminder24hSentAt: new Date() } : { reminder2hSentAt: new Date() } });
            }
            outcomes.push(outcome);
        }
        const pad = n => String(n).padStart(2, '0');
        return res.json({ response: true, dryRun, tz: CLINIC_TZ, now: `${nowP.y}-${pad(nowP.m)}-${pad(nowP.d)} ${pad(nowP.h)}:${pad(nowP.mi)}`, pending: outcomes });
    } catch (e) {
        console.error('triggerAppointmentReminders error:', e.message);
        return res.json({ response: false, error: e.message });
    }
});

module.exports = {
    createAppointment,
    getbyDateAppointment,
    delAppointment,
    editAppTime,
    calenderDates,
    changeStatus,
    filterAppointments,
    userResponseFromEmail,
    appointmentReport,
    allAppointments,
    triggerAppointmentReminders
    
}