import 'dotenv/config';
import dns from 'node:dns';
import mongoose from 'mongoose';
import { CallLog } from './models/CallLog.js';
import { Lead } from './models/Lead.js';
import { Vehicle } from './models/Vehicle.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/showroom-ai';

export const ROLLS_ROYCE_VEHICLES = [
  {
    brand: 'Rolls-Royce',
    model: 'Spectre',
    variant: 'EV Coupe',
    fuelType: 'EV',
    price: 75000000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Ghost',
    variant: 'Series II',
    fuelType: 'Petrol',
    price: 89500000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Ghost',
    variant: 'Extended',
    fuelType: 'Petrol',
    price: 101900000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Ghost',
    variant: 'Black Badge',
    fuelType: 'Petrol',
    price: 105200000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Phantom',
    variant: 'Series II',
    fuelType: 'Petrol',
    price: 104800000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Phantom',
    variant: 'Extended',
    fuelType: 'Petrol',
    price: 119500000,
    available: false,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Cullinan',
    variant: 'Series II',
    fuelType: 'Petrol',
    price: 105000000,
    available: true,
  },
  {
    brand: 'Rolls-Royce',
    model: 'Cullinan',
    variant: 'Black Badge',
    fuelType: 'Petrol',
    price: 122500000,
    available: true,
  },
];

async function seed() {
  if (
    MONGODB_URI.startsWith('mongodb+srv://') &&
    dns.getServers().every((ip) => ip === '127.0.0.1' || ip === '::1')
  ) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }

  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  console.log(
    `[Seed] Connected to host "${mongoose.connection.host}" (db: "${mongoose.connection.name}")`,
  );

  const [deletedVehicles, deletedLeads, deletedCalls] = await Promise.all([
    Vehicle.deleteMany({}),
    Lead.deleteMany({}),
    CallLog.deleteMany({}),
  ]);

  console.log('[Seed] Cleared collections:', {
    vehiclesDeleted: deletedVehicles.deletedCount,
    leadsDeleted: deletedLeads.deletedCount,
    callLogsDeleted: deletedCalls.deletedCount,
  });

  const inserted = await Vehicle.insertMany(ROLLS_ROYCE_VEHICLES);
  console.log(`[Seed] Inserted ${inserted.length} Rolls-Royce vehicles.`);

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('[Seed] Failed:', err.message);
  process.exit(1);
});
