import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';

const API_URL = 'http://localhost:3000/api/vehicles';

const INITIAL_FORM = {
  brand: '',
  model: '',
  variant: '',
  fuelType: 'Petrol',
  price: '',
  available: true,
};

export default function Inventory() {
  const [vehicles, setVehicles] = useState([]);
  const [form, setForm] = useState(INITIAL_FORM);
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fetchVehicles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axios.get(API_URL);
      setVehicles(data || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchVehicles();
  }, [fetchVehicles]);

  function handleChange(event) {
    const { name, value, type, checked } = event.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      await axios.post(API_URL, {
        ...form,
        price: Number(form.price),
      });
      setForm(INITIAL_FORM);
      await fetchVehicles();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const brands = useMemo(
    () => [...new Set(vehicles.map((v) => v.brand).filter(Boolean))].sort(),
    [vehicles],
  );

  const filteredVehicles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (brandFilter !== 'ALL' && v.brand !== brandFilter) return false;
      if (!q) return true;
      return `${v.brand} ${v.model} ${v.variant} ${v.fuelType}`.toLowerCase().includes(q);
    });
  }, [vehicles, search, brandFilter]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Vehicle Inventory</h1>
          <p>Manage multi-brand stock queried by your AI receptionist.</p>
        </div>
      </div>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={fetchVehicles}>
            Retry
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Add Vehicle</h3>
        </div>
        <form className="form-grid" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="brand">Brand</label>
            <input
              id="brand"
              name="brand"
              value={form.brand}
              onChange={handleChange}
              placeholder="e.g. Brand"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="model">Model</label>
            <input
              id="model"
              name="model"
              value={form.model}
              onChange={handleChange}
              placeholder="e.g. Model"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="variant">Variant</label>
            <input
              id="variant"
              name="variant"
              value={form.variant}
              onChange={handleChange}
              placeholder="e.g. Trim / Variant"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="fuelType">Fuel Type</label>
            <select
              id="fuelType"
              name="fuelType"
              value={form.fuelType}
              onChange={handleChange}
            >
              <option value="Petrol">Petrol</option>
              <option value="Diesel">Diesel</option>
              <option value="EV">EV</option>
              <option value="Hybrid">Hybrid</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="price">Price (INR)</label>
            <input
              id="price"
              name="price"
              type="number"
              min="0"
              value={form.price}
              onChange={handleChange}
              placeholder="e.g. 1500000"
              required
            />
          </div>

          <label className="checkbox-field">
            <input
              name="available"
              type="checkbox"
              checked={form.available}
              onChange={handleChange}
            />
            Available in stock
          </label>

          <button className="btn" type="submit" disabled={submitting}>
            {submitting ? 'Adding...' : 'Add Vehicle'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Catalog ({filteredVehicles.length})</h3>
        </div>

        <div className="toolbar">
          <input
            type="search"
            className="input search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brand, model, variant, or fuel..."
            aria-label="Search inventory"
          />
          <select
            className="input"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            aria-label="Filter by brand"
          >
            <option value="ALL">All Brands</option>
            {brands.map((brand) => (
              <option key={brand} value={brand}>
                {brand}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <>
            <div className="skeleton-line" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </>
        ) : filteredVehicles.length === 0 ? (
          <div className="empty-state">
            {vehicles.length === 0
              ? 'No vehicles in inventory yet. Add your first vehicle above.'
              : 'No vehicles match your search or brand filter.'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Brand</th>
                  <th>Model</th>
                  <th>Variant</th>
                  <th>Fuel Type</th>
                  <th>Price</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredVehicles.map((vehicle) => (
                  <tr key={vehicle._id}>
                    <td>{vehicle.brand}</td>
                    <td>{vehicle.model}</td>
                    <td>{vehicle.variant}</td>
                    <td>{vehicle.fuelType}</td>
                    <td className="num">INR {Number(vehicle.price).toLocaleString('en-IN')}</td>
                    <td>
                      <span
                        className={`badge ${
                          vehicle.available ? 'badge-green' : 'badge-red'
                        }`}
                      >
                        {vehicle.available ? 'Available' : 'Out of Stock'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
