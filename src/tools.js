import { Type } from '@google/genai';
import { Lead } from './models/Lead.js';
import { Vehicle } from './models/Vehicle.js';

/**
 * Gemini function declarations exposed to the Live API session.
 */
export const toolDeclarations = [
  {
    name: 'listVehicles',
    description:
      'List all vehicles currently stored in the showroom MongoDB inventory (brand, model, variant, fuel type, price, and availability). Always call this when the caller asks what cars are available.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        availableOnly: {
          type: Type.BOOLEAN,
          description:
            'If true, return only vehicles currently in stock. Defaults to false (returns full showroom catalog).',
        },
      },
    },
  },
  {
    name: 'getVehiclePrice',
    description:
      'Look up the real price, fuel type, and availability for a car model and optional variant in the showroom MongoDB inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        model: {
          type: Type.STRING,
          description:
            'The vehicle model name, e.g., "Ghost", "Cullinan", "Phantom", or "Spectre".',
        },
        variant: {
          type: Type.STRING,
          description:
            'Optional trim/variant name, e.g., "Series II", "Extended", "Black Badge", or "EV Coupe".',
        },
      },
      required: ['model'],
    },
  },
  {
    name: 'searchVehiclesByBudget',
    description:
      'Search available showroom vehicles whose price is less than or equal to a given maximum budget in INR (e.g., 90000000 for 9 Crore).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        maxPrice: {
          type: Type.NUMBER,
          description:
            'Maximum budget in INR as a plain number (e.g., 90000000 for 9 Crore, 110000000 for 11 Crore).',
        },
      },
      required: ['maxPrice'],
    },
  },
  {
    name: 'saveLead',
    description:
      'Save caller contact details and vehicle interest into the showroom Leads database when a customer wants a callback, quote, or private viewing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'The caller full name.',
        },
        phone: {
          type: Type.STRING,
          description: 'The caller phone number.',
        },
        interest: {
          type: Type.STRING,
          description: 'The vehicle model/variant the caller is interested in.',
        },
        budget: {
          type: Type.NUMBER,
          description: 'Optional budget mentioned by the caller in INR.',
        },
      },
      required: ['name', 'phone', 'interest'],
    },
  },
];

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExactCaseInsensitiveRegex(value) {
  return new RegExp(`^${escapeRegex(String(value).trim())}$`, 'i');
}

function stripBrandPrefix(modelName) {
  return String(modelName)
    .trim()
    .replace(/^rolls[-\s]?royce\s+/i, '')
    .trim();
}

function formatVehicleRecord(vehicle) {
  return {
    id: vehicle._id?.toString?.() || vehicle.id,
    brand: vehicle.brand,
    model: vehicle.model,
    variant: vehicle.variant,
    fuelType: vehicle.fuelType,
    price: vehicle.price,
    priceFormatted: `INR ${Number(vehicle.price).toLocaleString('en-IN')}`,
    available: vehicle.available,
  };
}

/**
 * List showroom vehicles directly from MongoDB.
 */
export async function listVehicles(availableOnlyOrArgs = false) {
  const availableOnly =
    typeof availableOnlyOrArgs === 'object' && availableOnlyOrArgs !== null
      ? Boolean(availableOnlyOrArgs.availableOnly)
      : Boolean(availableOnlyOrArgs);

  const filter = availableOnly ? { available: true } : {};
  const records = await Vehicle.find(filter).sort({ price: 1 }).lean();

  return {
    found: records.length > 0,
    availableOnly,
    count: records.length,
    vehicles: records.map(formatVehicleRecord),
  };
}

/**
 * Look up vehicle pricing and availability by model and optional variant using MongoDB.
 */
export async function getVehiclePrice(modelOrArgs, variantArg) {
  const rawModel =
    typeof modelOrArgs === 'object' && modelOrArgs !== null
      ? modelOrArgs.model
      : modelOrArgs;
  const rawVariant =
    typeof modelOrArgs === 'object' && modelOrArgs !== null
      ? modelOrArgs.variant
      : variantArg;

  const modelName = stripBrandPrefix(rawModel || '');
  const variantName = rawVariant ? String(rawVariant).trim() : '';

  if (!modelName) {
    return {
      found: false,
      error: 'Model name is required.',
      vehicles: [],
    };
  }

  const modelRegex = buildExactCaseInsensitiveRegex(modelName);

  if (variantName) {
    const variantRegex = buildExactCaseInsensitiveRegex(variantName);
    const vehicle = await Vehicle.findOne({
      model: modelRegex,
      variant: variantRegex,
    }).lean();

    if (vehicle) {
      return {
        found: true,
        query: { model: modelName, variant: variantName },
        count: 1,
        vehicles: [formatVehicleRecord(vehicle)],
      };
    }

    const availableVariants = await Vehicle.find({ model: modelRegex })
      .sort({ price: 1 })
      .lean();
    if (availableVariants.length > 0) {
      return {
        found: false,
        query: { model: modelName, variant: variantName },
        message: `No "${variantName}" variant found for model "${modelName}".`,
        availableVariants: availableVariants.map(formatVehicleRecord),
        vehicles: [],
      };
    }
  } else {
    const modelMatches = await Vehicle.find({ model: modelRegex })
      .sort({ price: 1 })
      .lean();
    if (modelMatches.length > 0) {
      return {
        found: true,
        query: { model: modelName, variant: null },
        count: modelMatches.length,
        vehicles: modelMatches.map(formatVehicleRecord),
      };
    }
  }

  const catalog = await Vehicle.find().sort({ price: 1 }).lean();
  return {
    found: false,
    query: { model: modelName, variant: variantName || null },
    message: `No vehicles found matching model "${modelName}".`,
    availableCatalog: catalog.map(formatVehicleRecord),
    vehicles: [],
  };
}

/**
 * Find available showroom vehicles within the specified maximum budget using MongoDB.
 */
export async function searchVehiclesByBudget(maxPriceOrArgs) {
  const rawPrice =
    typeof maxPriceOrArgs === 'object' && maxPriceOrArgs !== null
      ? maxPriceOrArgs.maxPrice
      : maxPriceOrArgs;
  const budget = Number(rawPrice);

  if (!Number.isFinite(budget) || budget <= 0) {
    return {
      found: false,
      error: 'maxPrice must be a positive number.',
      vehicles: [],
    };
  }

  const matches = await Vehicle.find({
    price: { $lte: budget },
    available: true,
  })
    .sort({ price: 1 })
    .lean();

  return {
    found: matches.length > 0,
    maxPrice: budget,
    currency: 'INR',
    count: matches.length,
    vehicles: matches.map(formatVehicleRecord),
  };
}

/**
 * Save a showroom caller lead into MongoDB.
 */
export async function saveLead(nameOrArgs, phoneArg, interestArg, budgetArg) {
  const isObj = typeof nameOrArgs === 'object' && nameOrArgs !== null;
  const callerName = String(isObj ? nameOrArgs.name ?? '' : nameOrArgs ?? '').trim();
  const callerPhone = String(isObj ? nameOrArgs.phone ?? '' : phoneArg ?? '').trim();
  const interestedVehicle = String(
    isObj ? nameOrArgs.interest ?? '' : interestArg ?? '',
  ).trim();
  const rawBudget = isObj ? nameOrArgs.budget : budgetArg;

  if (!callerName || !callerPhone || !interestedVehicle) {
    return {
      saved: false,
      error: 'name, phone, and interest are required to save a lead.',
    };
  }

  const numericBudget = Number(rawBudget);
  const leadData = {
    callerName,
    callerPhone,
    interestedVehicle,
    followUpRequired: true,
    ...(Number.isFinite(numericBudget) && numericBudget > 0
      ? { budget: numericBudget }
      : {}),
  };

  const lead = await Lead.create(leadData);

  return {
    saved: true,
    lead: {
      id: lead._id.toString(),
      callerName: lead.callerName,
      callerPhone: lead.callerPhone,
      interestedVehicle: lead.interestedVehicle,
      budget: lead.budget ?? null,
      followUpRequired: lead.followUpRequired,
    },
  };
}

const toolRegistry = {
  listVehicles: (args = {}) => listVehicles(args.availableOnly),
  getVehiclePrice: (args = {}) => getVehiclePrice(args.model, args.variant),
  searchVehiclesByBudget: (args = {}) => searchVehiclesByBudget(args.maxPrice),
  saveLead: (args = {}) =>
    saveLead(args.name, args.phone, args.interest, args.budget),
};

/**
 * Execute a named tool requested by Gemini and return a structured JSON object.
 */
export async function executeToolCall(name, args = {}) {
  const handler = toolRegistry[name];
  if (!handler) {
    return {
      error: `Unknown tool: ${name}`,
    };
  }
  return handler(args);
}
