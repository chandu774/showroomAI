import mongoose from 'mongoose';

const leadSchema = new mongoose.Schema(
  {
    callerName: {
      type: String,
      required: true,
      trim: true,
    },
    callerPhone: {
      type: String,
      required: true,
      trim: true,
    },
    interestedVehicle: {
      type: String,
      required: true,
      trim: true,
    },
    budget: {
      type: Number,
      min: 0,
    },
    followUpRequired: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  },
);

export const Lead = mongoose.model('Lead', leadSchema);
export default Lead;
