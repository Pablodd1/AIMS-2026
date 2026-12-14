const mongoose = require('mongoose');
// const { getCurrentDateGlobally, getCurrentTimeGlobally } = require('../Helper/getLocalDates');
const { Schema } = mongoose;

const AppointmentSchema = new Schema({
  patientID: {
    type: String,
    required: true,
  },
  doctorID: {
    type: String,
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    trim: true,
  },
  time: {
    type: String,
  },
  reminder: {
    type: String,
    required: true,
  },
  status: {
    type: String,
    enum: ['Scheduled', 'Cancelled', 'Complete', 'Pending'], // Enum for status field
    default: 'Pending', // Optional: set default value
  },
  userTimezone: {
    type: String, // Store the timezone
    required: true, // Ensure it's always provided
  },
  /* --- reminder pipeline (24h + 2h patient reminders; see triggerAppointmentReminders) --- */
  reminder24hSentAt: {
    type: Date,
  },
  reminder2hSentAt: {
    type: Date,
  },
  rescheduleRequested: {
    type: Boolean,
    default: false,
  },
  rescheduleRequestedAt: {
    type: Date,
  },
  /* --- patient confirmation (email/text confirm link -> green alert in calendar) --- */
  confirmation_status: {
    type: String,
    enum: ['none', 'confirmed', 'rescheduled', 'cancelled'],
    default: 'none',
  },
  confirmed_at: {
    type: Date,
  },

}, { timestamps: true });

AppointmentSchema.index({ doctorID: 1, status: 1, time: 1 });


// Middleware to set date and time before saving the document
// AppointmentSchema.pre('save', function (next) {
//   console.log('Pre-save middleware executed for Appointment');
  
//   if (this.isNew) {
//     const currentDate = getCurrentDateGlobally(this.userTimezone);
//     const currentTime = getCurrentTimeGlobally(this.userTimezone);

//     if (!currentDate || !currentTime) {
//       console.error('Error: Date or time is undefined');
//     } else {
//       this.time = `${this.time} ${currentTime}`;
//       console.log(`Date and time set to: ${this.time}`);
//     }
//   }
//   next();
// });

const Appointment = mongoose.model("Appointment", AppointmentSchema);

module.exports = Appointment;
