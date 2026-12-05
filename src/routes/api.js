import { Router } from 'express';
import mongoose from 'mongoose';
import { CallLog } from '../models/CallLog.js';
import { Lead } from '../models/Lead.js';
import { Vehicle } from '../models/Vehicle.js';
import {
  getCallStatusRecord,
  initiateOutgoingCall,
  requireStaffAuth,
  terminateOutgoingCall,
} from '../voice/outgoingCall.js';

const router = Router();

router.use((_req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: 'MongoDB is not connected. Start MongoDB and retry.',
    });
  }
  next();
});

router.get('/vehicles', async (_req, res) => {
  try {
    const vehicles = await Vehicle.find().sort({ createdAt: -1 }).lean();
    res.json(vehicles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/vehicles', async (req, res) => {
  try {
    const { brand, model, variant, fuelType, price, available } = req.body;

    if (!brand || !model || !variant || !fuelType || price === undefined) {
      return res.status(400).json({
        error: 'brand, model, variant, fuelType, and price are required.',
      });
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      return res.status(400).json({
        error: 'price must be a valid non-negative number.',
      });
    }

    const vehicle = await Vehicle.create({
      brand: String(brand).trim(),
      model: String(model).trim(),
      variant: String(variant).trim(),
      fuelType: String(fuelType).trim(),
      price: numericPrice,
      available: available !== undefined ? Boolean(available) : true,
    });

    res.status(201).json(vehicle);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/leads', async (_req, res) => {
  try {
    const leads = await Lead.find().sort({ createdAt: -1 }).lean();
    res.json(leads);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/calls', async (_req, res) => {
  try {
    const calls = await CallLog.find().sort({ createdAt: -1 }).lean();
    res.json(calls);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/calls/outgoing', requireStaffAuth, async (req, res) => {
  try {
    const phoneNumber = req.body?.to ?? req.body?.phoneNumber;
    const result = await initiateOutgoingCall(phoneNumber);
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/calls/:callSid/end', requireStaffAuth, async (req, res) => {
  try {
    const result = await terminateOutgoingCall(req.params.callSid);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.get('/calls/:callSid/status', async (req, res) => {
  try {
    const record = await getCallStatusRecord(req.params.callSid);
    if (!record) {
      return res.status(404).json({ error: 'Call record not found.' });
    }
    return res.json(record);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

export default router;
