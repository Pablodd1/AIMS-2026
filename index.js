const {updateDoctor,deleteDoctor,getDoctors,addDoctor,deleteAssistant,getAssistant,updateAssistant,addAssistant,createUser,signin,getUserInfo,updateProfile,checkUserToken,updateSignature,delSignature,updateProfiePicture,updateClinicLogo,updatEmailredentials,updatewebsiteURL,setEmptyPic,deletePatientHitory,updatePassword,sendQrCode,setOpenAiKey} = require('./controllers/userController')
const {createPatient,getPatients,getPatientById,updatePatient,getTodayPatients,getPaitentsCount,getTodayPatietnsForAppointment,addInstantPatient,updateVoiceIntake,searchPatientsByAlphabet,searchPatientsByType,searchPatientsByTypeAndLimit5,exportAllPatients,importPatients,searchPatientsGlobal} = require('./controllers/patientController')
const {createVisit,signVisit,viewReport,getVists,getAllVisits,editReport,delVisit , updateVisitDate,recentVisit,newReportMethodStoredIntoDb,generateReExamReport} = require('./controllers/Visits/visitController')
const { getRecentUsers,adminLogin , fetchAllDoctors, fetchAllAdmins,fecthDemoAccounts,demoUserCount,createDemoUser} = require("./controllers/adminController")
const { createAppointment , getbyDateAppointment , delAppointment , editAppTime , calenderDates , changeStatus, filterAppointments,userResponseFromEmail,appointmentReport,allAppointments,triggerAppointmentReminders} = require('./controllers/appointmentController')
const {sendFeedBack , fetchFeedBack , deleteFeedBackById } = require('./controllers/feedbackController')
require("dotenv").config();

// Global outbound email kill switch - stub nodemailer so every SMTP path is muted
if (process.env.AIMS_OUTBOUND_DISABLED === "true") {
  console.log("[AIMS] OUTBOUND KILL SWITCH ACTIVE - all SMS and email muted");
  const _nodemailer = require("nodemailer");
  _nodemailer.createTransport = () => ({
    sendMail: async (o) => { console.log("[AIMS] outbound email BLOCKED ->", o && o.to); return { response: "blocked:AIMS_OUTBOUND_DISABLED", messageId: "blocked" }; },
    verify: async () => true,
  });
}
const { mountLocalStorage } = require("./controllers/localstorage");
const { speechToTextForm ,patientDataToSummary , speechToTextFormWithOcr, extractPatientDataFromImage, downloadNoteAsAudio, validateRedFlags, suggestTreatment, extractDxCptCodes, generateNoteWithHistory, runQualityCheck, translateToEnglish, translateNote, interpretCommand, voiceAssistant, generateReportFromAudioFile, extractIntakeEntities, getNoteTemplate, saveNoteTemplate, preSignAudit } = require('./controllers/openaiController')
const { getRealtimeToken } = require('./controllers/voiceRealtimeController')
const { logActivity, getActivityLogs } = require('./controllers/activityLogController')
const { searchPatientFn, getPatientCalendarFn, scheduleAppointmentFn, startMedicalScribeFn, createPaymentFn, getPatientInfoFn, listTodayAppointmentsFn } = require('./controllers/voiceRealtimeFunctions')
const { makeInvoice , getAllInvoices , getInvoiceById , getInvoiceAnalyitcs , updateInvoice , deleteInvoice, invoiceStatus, getAllByStatus } = require('./controllers/Invoice/invoiceController')
const { uploadPDF, getDocuments , deleteDocument, updateDocumentDate } = require('./controllers/Documents/DocumentController')
const {  reportDocx , reportPdf ,createQuickDocx , reportDocxDirectDownload,ameriarePatientDocument,inspectionDownload} = require('./controllers/Downloads/downloadController')
const {  getObject , getSignedUrlForUpload , deleteObject} = require ('./controllers/AWS/AwsController')
const {  addNote, checkIn, getTodayCheckIns, deleteNote, getNotes } = require('./controllers/CheckInOutNotes/NotesController')
const { createLabResult, uploadLabFile, getLabResults, getLabResultById, deleteLabResult, exportLabResults, getLabTrends } = require('./controllers/labController')
const { seedDefaultNoteTypes, getNoteTypes, getNoteType, createNoteType, updateNoteType, deleteNoteType, getQuestionsForIntake } = require('./controllers/noteTypeController')
const { testFunc } = require('./controllers/testController')
const {
  patientLogin,
  getPatientAppointments,
  getPatientVisitHistory,
  patientAuth,
  getPatientDocuments,
  patientUploadDocument,
  getPatientMedications,
  explainMedication,
  publicIntake,
} = require('./controllers/patientPortalController')
const {
  getPatientVisits,
  exportVisitDocx,
} = require('./controllers/visitExportController')
const {
  searchMedicalCodes,
  getCodeCategories,
  addCustomCode,
  updateCustomCode,
  addFavoriteCode,
  removeFavoriteCode,
  getFavoriteCodes,
  getRecentCodes,
  runBillingCompliance,
} = require('./controllers/medicalCodesController')
const { updateNotificationSettings, getDailySchedule, sendDailySchedule, triggerDailySchedule, sendSmsCampaign, twilioInbound, getCampaignStats } = require('./controllers/notificationController')
const { protect } = require('./middleware/authMiddleware')
const bodyParser = require('body-parser');
const  ensureUploadsDirectory  = require('./Helper/makeDirectory')
const connectDB = require('./config/db')
const express = require("express");
const cors = require('cors');
const multer = require('multer');
const { agingBioHack } = require('./controllers/mailController')
connectDB()

// Seed default note types on first run
seedDefaultNoteTypes().catch(console.error);
// seedMedicalCodes().catch(console.error); // Temporarily disabled



// Call the function
ensureUploadsDirectory();




const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
});
const allowedOrigins = [
  'https://aimedicalscriber.com',
  'https://www.aimedicalscriber.com',
  'http://localhost:3000',
  'http://localhost:5173'
];
app.use(cors({
  origin: function (origin, cb) {
    if (!origin || allowedOrigins.indexOf(origin) !== -1) return cb(null, true);
    return cb(null, false); // unknown origins get no CORS headers
  },
  credentials: true
}));
mountLocalStorage(app);
app.use(bodyParser.json({ limit: '15mb' }));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.json({ limit: '15mb' })); // to accept json data

// Lightweight sliding-window rate limiter for public intake endpoints
const publicBuckets = new Map();
function publicRateLimit(maxHits, windowMs) {
  return (req, res, next) => {
    const ip = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const rec = publicBuckets.get(ip);
    if (!rec || now - rec.start > windowMs) {
      publicBuckets.set(ip, { start: now, hits: 1 });
      return next();
    }
    rec.hits += 1;
    if (rec.hits > maxHits) {
      return res.status(429).json({ response: false, success: false, msg: 'Too many requests, please wait a moment.' });
    }
    return next();
  };
}

const SAFE_MIME_EXT = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
};

//multer
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    // Define where to store the files
    cb(null, './uploads'); // Uploads directory should exist
  },
  filename: (req, file, cb) => {
    const mime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    const fromOrig = String(file.originalname || '').split('.').pop().replace(/[^a-z0-9]/gi, '').slice(0, 8);
    const ext = SAFE_MIME_EXT[mime] || fromOrig || 'bin';
    const safeField = String(file.fieldname || 'file').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'file';
    cb(null, `${safeField}-${Date.now()}.${ext}`);
  }
});

const uploadSet1 = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
});

//user Routes
app.post('/api/v1/auth/users/',createUser);
app.post('/api/v1/auth/jwt/create/',signin)
app.get('/api/v1/auth/users/me',protect,getUserInfo)
app.post('/api/post/updateProfile',protect,updateProfile)
app.post('/api/post/checkUserToken',protect,checkUserToken)
app.get('/api/get/checkUserToken',async(req,res)=>{const t=req.headers.authorization?.split(' ')[1];if(!t)return res.json({response:false,msg:'token missing'});try{const jwt=require('jsonwebtoken');const d=jwt.verify(t,process.env.JWTSECRET);const User=require('./models/User');const Doctor=require('./models/Doctor');const Assistant=require('./models/Assistant');let role='None';const u=await User.findOne({_id:d.id});if(u)role='Admin';else{const doc=await Doctor.findOne({_id:d.id});if(doc)role='Doctor';else{const a=await Assistant.findOne({_id:d.id});if(a)role='Assistant'}}return res.json({response:true,msg:'token is valid',role});}catch(e){return res.json({response:false,msg:'token is not valid'})}})
app.post('/api/post/updatEmailredentials',protect,updatEmailredentials)
app.post('/api/post/updatewebsiteURL',protect,updatewebsiteURL)
app.post('/api/post/setEmptyPic',protect,setEmptyPic)
app.post('/api/post/deletePatientHitory',protect,deletePatientHitory)
app.post('/api/post/updatePassword',protect,updatePassword)
app.post('/api/post/sendQrCode',protect,sendQrCode)
app.post('/api/post/setOpenAiKey',protect,setOpenAiKey)
// Notification settings — daily schedule delivery
app.post('/api/post/updateNotificationSettings',protect,updateNotificationSettings)
app.get('/api/get/dailySchedule',protect,getDailySchedule)
app.post('/api/post/sendDailySchedule',protect,sendDailySchedule)
app.post('/api/post/sendSmsCampaign',protect,sendSmsCampaign)
app.post('/api/post/twilioInbound',twilioInbound)
app.get('/api/get/campaignStats',protect,getCampaignStats)
app.get('/api/get/triggerDailySchedule',triggerDailySchedule)
//add-new-assistant
app.post('/api/post/addAssistant',protect,addAssistant)
app.post('/api/post/updateAssistant',protect,updateAssistant)
app.get('/api/get/getAssistants',protect,getAssistant)
app.delete('/api/delete/deleteAssistant',protect,deleteAssistant)
//add-new-doctors
app.post('/api/post/addDoctor',protect,addDoctor)
app.get('/api/get/getDoctors',protect,getDoctors)
app.delete('/api/delete/deleteDoctor',protect,deleteDoctor)
app.post('/api/post/updateDoctor',protect,updateDoctor)


//patient Routes
app.post('/api/post/createPatient',protect,createPatient)
app.get('/api/get/getPatients',protect,getPatients)
app.get('/api/get/getTodayPatients',protect,getTodayPatients)
app.get('/api/get/getPatientById', protect, getPatientById)
app.post('/api/post/updatePatient', protect, updatePatient)
app.get("/api/get/editReport",protect,editReport)
app.get('/api/get/getPaitentsCount',protect,getPaitentsCount)
app.get('/api/get/getTodayPatietnsForAppointment',protect,getTodayPatietnsForAppointment)
app.post('/api/post/addInstantPatient',protect,addInstantPatient)
app.post('/api/post/updateVoiceIntake', protect, updateVoiceIntake)
app.post('/api/post/searchPatientsByAlphabet',protect,searchPatientsByAlphabet)
app.post('/api/post/searchPatientsByType',protect,searchPatientsByType)
app.post('/api/post/searchPatientsByTypeAndLimit5',protect,searchPatientsByTypeAndLimit5)
app.post('/api/post/searchPatientsGlobal',protect,searchPatientsGlobal)
app.get('/api/get/exportAllPatients',protect,exportAllPatients)
app.post('/api/post/importPatients',protect,uploadSet1.single('file'),importPatients)

// Lab Results routes
app.post('/api/post/createLabResult',protect,createLabResult)
app.post('/api/post/uploadLabFile',protect,uploadSet1.single('file'),uploadLabFile)
app.get('/api/get/getLabResults',protect,getLabResults)
app.get('/api/get/getLabResultById',protect,getLabResultById)
app.delete('/api/delete/deleteLabResult',protect,deleteLabResult)
app.get('/api/get/exportLabResults',protect,exportLabResults)
app.get('/api/get/getLabTrends',protect,getLabTrends)

// Note Type routes (admin panel)
app.get('/api/get/getNoteTypes',protect,getNoteTypes)
app.get('/api/get/getNoteType',protect,getNoteType)
app.post('/api/post/createNoteType',protect,createNoteType)
app.put('/api/put/updateNoteType',protect,updateNoteType)
app.delete('/api/delete/deleteNoteType',protect,deleteNoteType)
app.get('/api/get/getQuestionsForIntake', getQuestionsForIntake)

//visit routes
app.post('/api/post/createVisit',protect,createVisit);
app.post('/api/post/signVisit',protect,signVisit);
app.post('/api/post/preSignAudit',protect,preSignAudit);
app.post('/api/post/activityLog', protect, logActivity);
app.get('/api/get/activityLogs', protect, getActivityLogs);
app.get("/api/get/viewReport",protect,viewReport)
app.get('/api/get/getVists',protect,getVists)
app.get('/api/get/getAllVisits',protect,getAllVisits)
app.delete('/api/del/delVisit',protect,delVisit)
app.post('/api/post/updateVisitDate',protect,updateVisitDate)
app.get('/api/get/recentVisit',protect,recentVisit)
app.post('/api/post/newReportMethodStoredIntoDb',protect,newReportMethodStoredIntoDb)
app.post('/api/v1/visits/generate-reexam-report',protect,generateReExamReport)

//admin routes
app.get('/api/get/getRecentUsers',protect,getRecentUsers)
app.post('/api/post/v1/auth/jwt/create/admin',adminLogin)


//admin -> feedback 
app.post('/api/post/sendFeedBack',sendFeedBack)
app.get('/api/get/fetchFeedBack',protect,fetchFeedBack)
app.post('/api/post/deleteFeedBackById',protect,deleteFeedBackById)
//admin->doctors
app.get('/api/get/fetchAllDoctors',protect,fetchAllDoctors)
//admin->admins
app.get('/api/get/fetchAllAdmins',protect,fetchAllAdmins)
//test routes
app.get('/api/get/test',protect,testFunc)
// System health
app.get('/api/health', async (req, res) => {
  const mongoose = require('mongoose');
  const uptime = process.uptime();
  const d = new Date(uptime * 1000);
  const days = Math.floor(uptime / 86400);
  const hours = Math.floor((uptime % 86400) / 3600);
  res.json({
    status: 'ok',
    uptime: `${days}d ${hours}h`,
    started: new Date(Date.now() - uptime * 1000).toISOString(),
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    memory: `${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`,
    version: '2.0',
    env: process.env.NODE_ENV || 'production',
  });
});


// admin->demo
app.post('/api/get/fecthDemoAccounts',fecthDemoAccounts)
app.post('/api/get/demoUserCount',demoUserCount)
app.post('/api/post/createDemoUser',protect,createDemoUser)

//signature
app.post('/api/post/updateSignature',protect,updateSignature)
app.post('/api/del/delSignature',protect,delSignature)

//profie pic
app.post('/api/post/updateProfiePicture',protect,updateProfiePicture)
//clinic logo
app.post('/api/post/updateClinicLogo',protect,updateClinicLogo)

//oepnai
app.post('/api/post/speechToText', protect, uploadSet1.single('file'),speechToTextForm)
app.post('/api/post/generateReportFromAudioFile', uploadSet1.single('file'), generateReportFromAudioFile)
app.get('/api/get/noteTemplate', protect, getNoteTemplate)
app.post('/api/post/noteTemplate', protect, saveNoteTemplate)
app.post('/api/post/speechToText/both',uploadSet1.fields([{ name: 'file1', maxCount: 1 },{ name: 'file2', maxCount: 1 },]),speechToTextFormWithOcr)
// Image OCR — replaces dead Flask/Django endpoint
app.post('/api/post/extractPatientDataFromImage',protect,uploadSet1.single('image'), extractPatientDataFromImage)
// Smart assistant — generates notes with previous visit history
app.post('/api/post/generateNoteWithHistory', protect, generateNoteWithHistory)
// Auto-treatment suggestions
app.post('/api/post/suggestTreatment', protect, suggestTreatment)
// Validate red flags
app.post('/api/post/validateRedFlags', protect, validateRedFlags)
app.post('/api/post/translateNote', protect, translateNote)
// Extract DX/CPT codes
app.post('/api/post/extractDxCptCodes', protect, extractDxCptCodes)
// Download note as audio
app.get('/api/get/downloadNoteAsAudio', protect, downloadNoteAsAudio)
// 3-Agent quality check
app.post('/api/post/runQualityCheck', protect, runQualityCheck)
// Translation — Spanish/Creole to English
app.post('/api/post/translateToEnglish', protect, translateToEnglish)
// AI command interpreter & Tactical Voice Command Center (multi-step NLU + Neural TTS)
const { voiceCommandPro, voiceSpeak } = require('./controllers/voiceCommandController')
const { getDeidentifiedPatientContext, clinicalBrainstorm } = require('./controllers/clinicalCopilotController')
app.post('/api/post/interpretCommand', protect, interpretCommand)
app.post('/api/post/voiceAssistant', protect, voiceCommandPro)
app.post('/api/post/voiceCommand', protect, voiceCommandPro)
app.post('/api/post/voiceSpeak', protect, voiceSpeak)
app.get('/api/get/deidentifiedPatientContext', protect, getDeidentifiedPatientContext)
app.post('/api/post/clinicalBrainstorm', protect, clinicalBrainstorm)

// ── Legacy AI compat (aims-service2) — chat threads, custom-prompt Generate,
// audio->text, lab interpreter, voice intake 2.0. Old service used the retired
// OpenAI Assistants API; reimplemented on chat.completions in one controller.
const legacyAi = require('./controllers/legacyAiCompatController')
const { saveScribeDraft, getScribeDraft, uploadScribeAudio } = require('./controllers/scribeController')
const { getBillingPortalSession, sendToBillingAi } = require('./controllers/billingAiBridgeController')
app.get('/api/get/billingPortalSession', protect, getBillingPortalSession)
app.post('/api/post/sendToBillingAi', protect, sendToBillingAi)
app.get('/api/create/thread', legacyAi.createThread)
app.post('/api/create/message', legacyAi.createMessage)
app.post('/api/create/run', legacyAi.createRun)
app.post('/api/get/runStatus', legacyAi.getRunStatus)
app.get('/api/get/messages', legacyAi.listMessages)
app.post('/api/cancel/cancelRun', legacyAi.cancelRun)
app.post('/api/post/testingNewReportMethod', legacyAi.testingNewReportMethod)
app.post('/api/get/transcription', uploadSet1.single('file'), legacyAi.getTranscription)
// Scribe durability: transcript draft autosave + consult audio backup (crash-safe live consults)
app.post('/api/post/scribeDraft', protect, saveScribeDraft)
app.get('/api/get/scribeDraft', protect, getScribeDraft)
app.post('/api/post/scribeAudio', protect, uploadSet1.single('file'), uploadScribeAudio)

app.post('/api/post/newAssistant', uploadSet1.single('file'), legacyAi.newAssistant)
app.post('/api/post/clearConversations', legacyAi.clearConversations)
app.post('/api/openai/voiceIntake2.0', uploadSet1.single('file'), legacyAi.voiceIntake2o)

// Medical codes (DX/CPT) — Phase 1 port from NEW-AIMS-UPGRADED
app.post('/api/post/searchMedicalCodes', protect, searchMedicalCodes)
app.get('/api/get/getCodeCategories', protect, getCodeCategories)
app.post('/api/post/addCustomCode', protect, addCustomCode)
app.post('/api/post/updateCustomCode', protect, updateCustomCode)
app.post('/api/post/addFavoriteCode', protect, addFavoriteCode)
app.post('/api/post/removeFavoriteCode', protect, removeFavoriteCode)
app.get('/api/get/getFavoriteCodes', protect, getFavoriteCodes)
app.get('/api/get/getRecentCodes', protect, getRecentCodes)
app.post('/api/post/runBillingCompliance', protect, runBillingCompliance)

app.post('/api/post/extractIntakeEntities', publicRateLimit(30, 15 * 60 * 1000), extractIntakeEntities)
app.post('/api/post/patientDataToSummary', protect, patientDataToSummary)

// Voice Realtime API
app.post('/api/v1/voice/realtime-token', protect, getRealtimeToken)
app.post('/api/v1/voice/search-patient', protect, searchPatientFn)
app.post('/api/v1/voice/patient-calendar', protect, getPatientCalendarFn)
app.post('/api/v1/voice/schedule-appointment', protect, scheduleAppointmentFn)
app.post('/api/v1/voice/start-scribe', protect, startMedicalScribeFn)
app.post('/api/v1/voice/create-payment', protect, createPaymentFn)
app.post('/api/v1/voice/patient-info', protect, getPatientInfoFn)
app.post('/api/v1/voice/today-appointments', protect, listTodayAppointmentsFn)

//appointments
app.post('/api/post/createAppointment',protect,createAppointment)
app.post('/api/get/getbyDateAppointment',protect,getbyDateAppointment)
app.post('/api/del/delAppointment',protect,delAppointment)
app.post('/api/edit/editAppTime',protect,editAppTime)
app.post('/api/post/changeStatus',protect,changeStatus)
app.post('/api/get/calenderDates',protect,calenderDates)
app.post('/api/post/filterAppointments',protect,filterAppointments)
app.post('/api/post/userResponseFromEmail',userResponseFromEmail) // change status
app.get('/api/get/userResponseFromEmail',userResponseFromEmail) /// allow to user to change status
app.get('/api/get/triggerAppointmentReminders',triggerAppointmentReminders) // internal cron: 24h + 2h patient reminders
app.get('/api/get/appointmentReport',protect,appointmentReport)
app.get('/api/get/allAppointments',protect,allAppointments)
// documents 
app.post('/api/post/uploadPDF',protect,uploadPDF)
app.post('/api/get/getDocuments',protect,getDocuments)
app.delete('/api/delete/deleteDocument',protect,deleteDocument)
app.post('/api/post/updateDocumentDate',protect,updateDocumentDate)

//Invoice
app.post('/api/post/makeInvoice',protect,makeInvoice)
app.get('/api/get/getAllInvoices',protect,getAllInvoices)
app.post('/api/post/getInvoiceById',protect,getInvoiceById)
app.post('/api/post/getInvoiceAnalyitcs',protect,getInvoiceAnalyitcs)
app.post('/api/post/updateInvoice',protect,updateInvoice)
app.delete('/api/delete/deleteInvoice',protect,deleteInvoice)
app.post('/api/post/invoiceStatus',protect,invoiceStatus)
// --- Terminal payments (Poynt / GoDaddy Payments) ---
const { recordTerminalPayment, getUnmatchedPayments, assignPayment, getTerminalPayments } = require('./controllers/Payment/terminalPaymentController')
const requireInternalKey = require('./middleware/internalKey')
app.post('/api/internal/terminal-payment', requireInternalKey, recordTerminalPayment)
app.get('/api/get/getTerminalPayments', protect, getTerminalPayments)
app.get('/api/get/getUnmatchedPayments', protect, getUnmatchedPayments)
app.post('/api/post/assignTerminalPayment', protect, assignPayment)

app.get('/api/get/getAllByStatus',protect,getAllByStatus)


//Downloads (report,pdf)
app.get('/api/get/reportDocx',protect,reportDocx)
app.get('/api/get/reportPdf',protect,reportPdf)
app.get('/api/post/createQuickDocx',protect,createQuickDocx)
app.post('/api/post/reportDocxDirectDownload',protect,reportDocxDirectDownload)
app.post('/api/post/ameriarePatientDocument',protect,ameriarePatientDocument)
//inspection
app.post('/api/post/inspectionDownload',protect,inspectionDownload)
// Visit timeline & export
app.get('/api/get/getPatientVisits', protect, getPatientVisits)
app.get('/api/get/exportVisitDocx/:visitId', protect, exportVisitDocx)

// Patient Portal
app.post('/api/post/patientLogin', patientLogin)
app.get('/api/get/patientAppointments', patientAuth, getPatientAppointments)
app.get('/api/get/patientVisitHistory', patientAuth, getPatientVisitHistory)
app.get('/api/get/patientDocuments', patientAuth, getPatientDocuments)
app.post('/api/post/patientUploadDocument', express.json({limit:'20mb'}), patientAuth, patientUploadDocument)
app.get('/api/get/patientMedications', patientAuth, getPatientMedications);
app.post('/api/post/explainMedication', patientAuth, explainMedication);
// public: patients open /intake/<docId> with no session
app.post('/api/post/publicIntake', publicRateLimit(20, 15 * 60 * 1000), publicIntake)


//AWS-S3
app.get('/api/get/getSignedUrlForUpload',protect,getSignedUrlForUpload)
app.get('/api/get/getObject',protect,getObject)
app.delete('/api/delete/deleteObject',protect,deleteObject)

//CheckIn/OutNotes
app.get('/api/get/getNotes',protect,getNotes)
app.post('/api/post/addNote',protect,addNote)
app.post('/api/post/checkIn',protect,checkIn)
const { submitConsent, getConsents, getConsentForms } = require('./controllers/consentController')
app.post('/api/post/submitConsent', protect, submitConsent)
app.get('/api/get/getConsents', protect, getConsents)
app.get('/api/get/getConsentForms', protect, getConsentForms)
app.get('/api/get/getTodayCheckIns',protect,getTodayCheckIns)
app.delete('/api/delete/deleteNote/:id',protect,deleteNote)


//agingBioHack
app.post('/api/post/email/agingbiohack',agingBioHack)

// Core web and API discovery routes
app.get("/", (req, res) => {
    res.send("AIMS backend api routes running");
});
app.get("/robots.txt", (req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n");
});
app.get("/sitemap.xml", (req, res) => {
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>/</loc></url>
  <url><loc>/categories</loc></url>
  <url><loc>/products</loc></url>
  <url><loc>/contact</loc></url>
</urlset>`);
});
app.get("/categories", (req, res) => {
    res.json({ response: true, categories: ["Chiropractic", "Physical Therapy", "Rehabilitation", "Wellness"] });
});
app.get("/products", (req, res) => {
    res.json({ response: true, services: ["SOAP Note Scribe", "CPT/ICD-10 Coding", "Patient Portal"] });
});
app.get("/contact", (req, res) => {
    res.json({ response: true, clinic: "AIMS Medical Wellness", status: "operational" });
});

const { startCampaignScheduler, getScheduledCampaignsStatus } = require('./utils/campaignScheduler');
app.get('/api/get/scheduledCampaigns', protect, getScheduledCampaignsStatus);

// Global JSON error middleware for /api/* routes so clients never fail parsing Express default HTML 500s
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err && err.status ? err.status : (err && err.type === 'entity.too.large' ? 413 : 500);
  console.error('[express-error]', req.method, req.originalUrl, (err && (err.stack || err.message)) || err);
  res.status(status).json({ response: false, success: false, msg: (err && err.message) || 'Internal server error' });
});

const PORT = process.env.PORT || 4000;

app.listen(
  PORT,
  () => {
    console.log(`Server running on PORT ${PORT}...`);
    startCampaignScheduler();
  }
);


// last-resort guard: an undecodable patient image (pdfkit/png-js raises an uncaught zlib
// error) must not take the whole EHR down. Log it and keep serving; the request that
// caused it already fails closed (400) in the consent controller.
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", (err && (err.stack || err.message)) || err);
});
