import mongoose from 'mongoose';

const callLogSchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    direction: {
      type: String,
      enum: ['inbound', 'outgoing', 'browser'],
      default: 'inbound',
    },
    to: {
      type: String,
      default: '',
      trim: true,
    },
    from: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      default: 'completed',
      trim: true,
    },
    duration: {
      type: Number,
      default: 0,
      min: 0,
    },
    transcript: {
      type: String,
      default: '',
    },
    summary: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  },
);

export const CallLog = mongoose.model('CallLog', callLogSchema);
export default CallLog;
