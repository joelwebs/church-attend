
import { useEffect, useState, type FormEvent } from "react";
import {
  CalendarDays,
  CalendarCheck,
  Plus,
  Clock,
  MapPin,
  X,
  Pencil,
  Search,
  QrCode,
  CheckCircle,
  Lock,
  Ban,
  RefreshCw,
  Download,
  Copy,
  ExternalLink,
  Check,
} from "lucide-react";

import Button from "../components/common/Button";
import BackButton from "../components/common/BackButton";

import {
  getServices,
  createService,
  updateService,
  openService,
  closeService,
  cancelService,
  generateServiceQR,
  revokeServiceQR,
} from "../api/services";

import type {
  ChurchService,
  ServiceFormData,
  GeneratedQRCode,
} from "../types/service";

import "../styles/services.css";

const emptyForm: ServiceFormData = {
  name: "",
  date: "",
  start_time: "",
  end_time: "",
  venue: "",
  attendance_start: "",
  attendance_end: "",
};

function getErrorMessage(error: unknown): string {
  const err = error as {
    response?: { data?: unknown };
    message?: string;
  };

  const data = err.response?.data;

  if (data && typeof data === "object") {
    return Object.entries(data)
      .map(([field, value]) => {
        const message = Array.isArray(value)
          ? value.join(" ")
          : typeof value === "object"
            ? JSON.stringify(value)
            : String(value);

        return `${field}: ${message}`;
      })
      .join(" ");
  }

  return err.message || "Something went wrong. Please try again.";
}

function toBackendDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();

  date.setHours(hours, minutes, 0, 0);

  return date.toLocaleTimeString("en-GH", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDateTime(dateTime: string): string {
  return new Date(dateTime).toLocaleTimeString("en-GH", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function getStatusLabel(status: ChurchService["status"]): string {
  const labels: Record<ChurchService["status"], string> = {
    scheduled: "Scheduled",
    open: "Open",
    closed: "Closed",
    cancelled: "Cancelled",
  };

  return labels[status];
}

function isSunday(date: string): boolean {
  return new Date(`${date}T12:00:00`).getDay() === 0;
}

function getFiveSundayServices(
  services: ChurchService[]
): ChurchService[] {
  const today = new Date().toLocaleDateString("en-CA");

  const sundayServices = services
    .filter((service) => isSunday(service.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const upcoming = sundayServices.filter(
    (service) => service.date >= today
  );

  const past = sundayServices
    .filter((service) => service.date < today)
    .sort((a, b) => b.date.localeCompare(a.date));

  return [...upcoming, ...past].slice(0, 5);
}

export default function ServicesPage() {
  const [services, setServices] = useState<ChurchService[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [formData, setFormData] = useState<ServiceFormData>(emptyForm);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [qrData, setQrData] = useState<GeneratedQRCode | null>(null);
  const [qrServiceName, setQrServiceName] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);

  async function loadServices() {
    setLoading(true);
    setError("");

    try {
      const allServices: ChurchService[] = [];
      let page = 1;

      while (true) {
        const response = await getServices("", page);
        allServices.push(...response.results);

        if (response.results.length < 20) {
          break;
        }

        page += 1;
      }

      setServices(allServices);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadServices();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  const today = new Date().toLocaleDateString("en-CA");

  const sundayServices = getFiveSundayServices(services);

  const filteredServices = sundayServices.filter((service) => {
    const term = search.trim().toLowerCase();

    return (
      service.name.toLowerCase().includes(term) ||
      service.venue.toLowerCase().includes(term)
    );
  });

  const upcomingCount = services.filter(
    (service) =>
      service.date >= today && service.status === "scheduled"
  ).length;

  const openCount = services.filter(
    (service) => service.status === "open"
  ).length;

  const closedCount = services.filter(
    (service) => service.status === "closed"
  ).length;

  function openCreateForm() {
    setEditingId(null);
    setFormData(emptyForm);
    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function openEditForm(service: ChurchService) {
    setEditingId(service.id);

    setFormData({
      name: service.name,
      date: service.date,
      start_time: service.start_time.slice(0, 5),
      end_time: service.end_time.slice(0, 5),
      venue: service.venue,
      attendance_start: new Date(service.attendance_start)
        .toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
      attendance_end: new Date(service.attendance_end)
        .toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
    });

    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setFormData(emptyForm);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (formData.end_time <= formData.start_time) {
      setError("End time must be after start time.");
      return;
    }

    if (formData.attendance_end <= formData.attendance_start) {
      setError("Attendance end must be after attendance start.");
      return;
    }

    if (
      formData.attendance_start < formData.start_time ||
      formData.attendance_end > formData.end_time
    ) {
      setError("The attendance window must fall within the service time.");
      return;
    }

    const payload: ServiceFormData = {
      name: formData.name.trim(),
      date: formData.date,
      start_time: formData.start_time,
      end_time: formData.end_time,
      venue: formData.venue.trim(),
      attendance_start: toBackendDateTime(
        formData.date,
        formData.attendance_start
      ),
      attendance_end: toBackendDateTime(
        formData.date,
        formData.attendance_end
      ),
    };

    setSaving(true);

    try {
      if (editingId) {
        await updateService(editingId, payload);
        setSuccess("Service updated successfully.");
      } else {
        await createService(payload);
        setSuccess("Service created successfully.");
      }

      closeForm();
      await loadServices();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleServiceAction(
    id: string,
    action: "open" | "close" | "cancel"
  ) {
    if (action === "cancel") {
      const confirmed = window.confirm(
        "Are you sure you want to cancel this service?"
      );

      if (!confirmed) return;
    }

    setActionLoading(id);
    setError("");
    setSuccess("");

    try {
      if (action === "open") {
        await openService(id);
        setSuccess("Service opened successfully.");
      } else if (action === "close") {
        await closeService(id);
        setSuccess("Service closed successfully.");
      } else {
        await cancelService(id);
        setSuccess("Service cancelled successfully.");
      }

      await loadServices();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setActionLoading(null);
    }
  }

  async function handleGenerateQR(service: ChurchService) {
    setActionLoading(service.id);
    setError("");
    setSuccess("");
    setLinkCopied(false);

    try {
      const result = await generateServiceQR(service.id);

      setQrData(result);
      setQrServiceName(service.name);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setActionLoading(null);
    }
  }

  function downloadQRCode() {
    if (!qrData?.qr_code) return;

    const link = document.createElement("a");

    link.href = qrData.qr_code;
    link.download = `${qrServiceName
      .trim()
      .replace(/[^a-z0-9]+/gi, "-")}-attendance-qr.png`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleCopyCheckInLink() {
    if (!qrData?.check_in_url) {
      setError("Check-In link is not available.");
      return;
    }

    try {
      await navigator.clipboard.writeText(qrData.check_in_url);
      setLinkCopied(true);
      setSuccess("Check-In link copied successfully.");
      setError("");
    } catch {
      setError(
        "Unable to copy the link. Please open Check-In and copy the URL from your browser."
      );
    }
  }

  function handleOpenCheckIn() {
    if (!qrData?.check_in_url) {
      setError("Check-In link is not available.");
      return;
    }

    window.open(qrData.check_in_url, "_blank", "noopener,noreferrer");
  }

  async function handleRevokeQR() {
    if (!qrData) return;

    const confirmed = window.confirm(
      "Revoke this QR code? It will no longer work."
    );

    if (!confirmed) return;

    setActionLoading(qrData.service_id);
    setError("");

    try {
      await revokeServiceQR(qrData.service_id);

      setQrData(null);
      setLinkCopied(false);
      setSuccess("QR code revoked successfully.");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setActionLoading(null);
    }
  }

  function closeQRModal() {
    setQrData(null);
    setLinkCopied(false);
  }

  return (
    <div className="page-container services-page">
      <BackButton fallback="/dashboard" />

      <div className="page-header services-page-header">
        <div>
          <span className="page-eyebrow">CHURCH MANAGEMENT</span>
          <h1>Church Services</h1>
          <p>Schedule services and manage attendance QR codes.</p>
        </div>

        <Button
          className="add-service-icon"
          leftIcon={<Plus size={18} />}
          onClick={openCreateForm}
        >
          Service
        </Button>
      </div>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="form-success" role="status">
          {success}
        </div>
      )}

      <section className="service-summary">
        <div className="service-summary-card">
          <div className="summary-icon blue">
            <CalendarDays size={21} />
          </div>
          <div>
            <span>Total Services</span>
            <h2>{services.length}</h2>
          </div>
        </div>

        <div className="service-summary-card">
          <div className="summary-icon green">
            <CalendarCheck size={21} />
          </div>
          <div>
            <span>Upcoming Services</span>
            <h2>{upcomingCount}</h2>
          </div>
        </div>

        <div className="service-summary-card">
          <div className="summary-icon grey">
            <CheckCircle size={21} />
          </div>
          <div>
            <span>Open Services</span>
            <h2>{openCount}</h2>
          </div>
        </div>

        <div className="service-summary-card">
          <div className="summary-icon grey">
            <Lock size={21} />
          </div>
          <div>
            <span>Closed Services</span>
            <h2>{closedCount}</h2>
          </div>
        </div>
      </section>

      {showForm && (
        <div
          className="service-form-overlay"
          onClick={closeForm}
        >
          <section
            className="service-form-card service-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="service-form-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="service-form-header">
              <div>
                <h2 id="service-form-title">
                  {editingId ? "Edit Service" : "Create New Service"}
                </h2>
                <p>Enter the service and attendance details.</p>
              </div>

              <button
                type="button"
                className="close-form-button"
                onClick={closeForm}
                aria-label="Close form"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="service-form-grid">
                <div className="form-group">
                  <label htmlFor="service-name">Service Name *</label>
                  <input
                    id="service-name"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    placeholder="e.g. Sunday Worship Service"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="service-date">Service Date *</label>
                  <input
                    id="service-date"
                    type="date"
                    value={formData.date}
                    onChange={(e) =>
                      setFormData({ ...formData, date: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="service-start">Start Time *</label>
                  <input
                    id="service-start"
                    type="time"
                    value={formData.start_time}
                    onChange={(e) =>
                      setFormData({ ...formData, start_time: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="service-end">End Time *</label>
                  <input
                    id="service-end"
                    type="time"
                    value={formData.end_time}
                    onChange={(e) =>
                      setFormData({ ...formData, end_time: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="service-venue">Venue</label>
                  <input
                    id="service-venue"
                    value={formData.venue}
                    onChange={(e) =>
                      setFormData({ ...formData, venue: e.target.value })
                    }
                    placeholder="e.g. Main Auditorium"
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="attendance-start">
                    Attendance Opens *
                  </label>
                  <input
                    id="attendance-start"
                    type="time"
                    value={formData.attendance_start}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        attendance_start: e.target.value,
                      })
                    }
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="attendance-end">
                    Attendance Closes *
                  </label>
                  <input
                    id="attendance-end"
                    type="time"
                    value={formData.attendance_end}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        attendance_end: e.target.value,
                      })
                    }
                    required
                  />
                </div>
              </div>

              <div className="form-actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeForm}
                >
                  Cancel
                </Button>

                <Button type="submit" loading={saving}>
                  {editingId ? "Save Changes" : "Create Service"}
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}

      <section className="services-section">
        <div className="services-section-header">
          <div>
            <h2>Sunday Services</h2>
            <p>Showing up to five recent and upcoming Sunday services.</p>
          </div>

          <Button
            className="refresh-icon"
            variant="outline"
            size="small"
            leftIcon={<RefreshCw size={15} />}
            onClick={loadServices}
            loading={loading}
          >
            Refresh
          </Button>
        </div>

        <div className="service-search">
          <Search size={19} />
          <input
            type="search"
            placeholder="Search service or venue..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <div className="page-card service-empty">
            <RefreshCw size={30} className="loading-icon" />
            <p>Loading services...</p>
          </div>
        ) : filteredServices.length === 0 ? (
          <div className="page-card service-empty">
            <div className="empty-service-icon">
              <CalendarDays size={32} />
            </div>
            <h2>No Sunday Services Found</h2>
            <p>
              {search
                ? "Try searching with another name or venue."
                : "Create a Sunday service to get started."}
            </p>

            {!search && (
              <Button
                className="firstcreate"
                leftIcon={<Plus size={17} />}
                onClick={openCreateForm}
              >
                Create First Service
              </Button>
            )}
          </div>
        ) : (
          <div className="services-grid">
            {filteredServices.map((service) => (
              <article className="service-card" key={service.id}>
                <div className="service-card-top">
                  <div className="service-icon">
                    <CalendarDays size={22} />
                  </div>

                  <span className={`service-status ${service.status}`}>
                    {getStatusLabel(service.status)}
                  </span>
                </div>

                <h3>{service.name}</h3>

                <div className="service-details">
                  <p>
                    <CalendarDays size={17} />
                    <span>{formatDate(service.date)}</span>
                  </p>

                  <p>
                    <Clock size={17} />
                    <span>
                      {formatTime(service.start_time)} –{" "}
                      {formatTime(service.end_time)}
                    </span>
                  </p>

                  <p>
                    <MapPin size={17} />
                    <span>{service.venue || "Venue not specified"}</span>
                  </p>

                  <p>
                    <Clock size={17} />
                    <span>
                      Attendance: {formatDateTime(service.attendance_start)} –{" "}
                      {formatDateTime(service.attendance_end)}
                    </span>
                  </p>
                </div>

                <div className="service-card-footer">
                  {service.status === "scheduled" && (
                    <>
                      <Button
                        size="small"
                        onClick={() =>
                          handleServiceAction(service.id, "open")
                        }
                        loading={actionLoading === service.id}
                      >
                        <CheckCircle size={15} />
                        Open Service
                      </Button>

                      <Button
                        size="small"
                        variant="outline"
                        leftIcon={<Pencil size={15} />}
                        onClick={() => openEditForm(service)}
                      >
                        Edit
                      </Button>

                      <Button
                        size="small"
                        variant="danger"
                        leftIcon={<Ban size={15} />}
                        onClick={() =>
                          handleServiceAction(service.id, "cancel")
                        }
                        loading={actionLoading === service.id}
                      >
                        Cancel
                      </Button>
                    </>
                  )}

                  {service.status === "open" && (
                    <>
                      <Button
                        className="generate-qr-icon"
                        size="small"
                        leftIcon={<QrCode size={15} />}
                        onClick={() => handleGenerateQR(service)}
                        loading={actionLoading === service.id}
                      >
                        Generate QR
                      </Button>

                      <Button
                        className="generate-qr-icon"
                        size="small"
                        variant="secondary"
                        leftIcon={<Lock size={15} />}
                        onClick={() =>
                          handleServiceAction(service.id, "close")
                        }
                        loading={actionLoading === service.id}
                      >
                        Close Service
                      </Button>
                    </>
                  )}

                  {(service.status === "closed" ||
                    service.status === "cancelled") && (
                    <p className="service-final-message">
                      <CheckCircle size={16} />
                      {service.status === "closed"
                        ? "This service has been closed."
                        : "This service has been cancelled."}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {qrData && (
        <div
          className="qr-modal-overlay"
          onClick={closeQRModal}
        >
          <div
            className="qr-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="close-form-button qr-close"
              onClick={closeQRModal}
              aria-label="Close QR code"
            >
              <X size={20} />
            </button>

            <div className="qr-modal-content">
              <div className="qr-heading-icon">
                <QrCode size={27} />
              </div>

              <h2 id="qr-modal-title">Attendance QR Code</h2>
              <p className="qr-service-name">{qrServiceName}</p>

              <div className="qr-image-container">
                <img
                  src={qrData.qr_code}
                  alt={`Attendance QR code for ${qrServiceName}`}
                  className="qr-code-image"
                />
              </div>

              <p className="qr-instruction">
                Display this QR code at the church entrance. Members can scan
                it to open the Check-In page.
              </p>

              <p className="qr-expiry">
                <Clock size={15} />
                Expires:{" "}
                {new Date(qrData.expires_at).toLocaleString("en-GH")}
              </p>

              <div className="qr-link-section">
                <div className="qr-link-heading">
                  <ExternalLink size={17} />
                  <span>Alternative Check-In Link</span>
                </div>

                <p>Open this link directly or share it with members.</p>

                <div className="qr-link-display">
                  <span>{qrData.check_in_url}</span>
                </div>

                <div className="qr-link-actions">
                  <button
                    type="button"
                    className="qr-open-link-button"
                    onClick={handleOpenCheckIn}
                  >
                    <ExternalLink size={16} />
                    Open Check-In
                  </button>

                  <button
                    type="button"
                    className="qr-copy-link-button"
                    onClick={handleCopyCheckInLink}
                  >
                    {linkCopied ? (
                      <>
                        <Check size={16} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy size={16} />
                        Copy Link
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="qr-modal-actions">
                <button
                  type="button"
                  className="qr-download-button"
                  onClick={downloadQRCode}
                >
                  <Download size={17} />
                  Download QR Code
                </button>

                <Button
                  variant="danger"
                  onClick={handleRevokeQR}
                  loading={actionLoading === qrData.service_id}
                >
                  <Ban size={16} />
                  Revoke QR Code
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
