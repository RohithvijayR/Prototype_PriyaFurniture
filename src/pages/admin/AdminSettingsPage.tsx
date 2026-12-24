import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, Building2, FileText, Landmark, RefreshCw, Save } from 'lucide-react';
import {
  AdminErpError,
  fetchAdminBusinessSettings,
  saveAdminBusinessSettings,
} from '../../services/adminErpService';
import type { AdminBusinessSettingsRecord } from '../../types/adminErp';
import {
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminPageHeader,
  formatDateTime,
} from '../../components/admin/AdminUiPrimitives';

export function AdminSettingsPage() {
  const [settings, setSettings] = useState<AdminBusinessSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { settings: loaded } = await fetchAdminBusinessSettings();
      setSettings(loaded);
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load business settings.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!settings) return;
    setSaveError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const { settings: saved } = await saveAdminBusinessSettings(settings);
      setSettings(saved);
      setFeedback('Business settings saved to Firestore (/settings/general, /settings/quotation, /settings/catalogue).');
    } catch (err) {
      setSaveError(
        err instanceof AdminErpError ? err.message : 'Unable to save business settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Administration · Business Configuration"
        title="Business Settings"
        description="Configure Priya Furniture's company profile, GST & bank billing details, default quotation terms and validity, catalogue display preferences, and operational notifications."
        actions={
          <button
            type="button"
            onClick={() => void loadSettings()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>
        }
      />

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {saveError && (
        <div className="px-4 py-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          {saveError}
        </div>
      )}

      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error || !settings ? (
        <AdminErrorState
          code={error?.code}
          message={error?.message || 'Unable to load settings.'}
          onRetry={() => void loadSettings()}
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* 1. Company Profile & Contact */}
          <AdminGlassPanel className="p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E9E0D3] dark:border-slate-800 pb-3">
              <Building2 className="w-4 h-4 text-[#9B4D17] dark:text-amber-400" />
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Company Profile &amp; Contact Information
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={settings.general.companyDisplayName}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, companyDisplayName: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Legal Entity Name
                </label>
                <input
                  type="text"
                  required
                  value={settings.general.legalEntityName}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, legalEntityName: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Contact Email
                </label>
                <input
                  type="email"
                  value={settings.general.contactEmail}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, contactEmail: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Sales Phone Number
                </label>
                <input
                  type="tel"
                  value={settings.general.contactPhone}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, contactPhone: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  WhatsApp Business Number
                </label>
                <input
                  type="tel"
                  value={settings.general.whatsappNumber}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, whatsappNumber: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Factory / Showroom Address
                </label>
                <input
                  type="text"
                  value={settings.general.factoryAddress}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, factoryAddress: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  City
                </label>
                <input
                  type="text"
                  value={settings.general.city}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, city: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  State
                </label>
                <input
                  type="text"
                  value={settings.general.state}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, state: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  PIN / Postal Code
                </label>
                <input
                  type="text"
                  value={settings.general.postalCode}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, postalCode: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
            </div>
          </AdminGlassPanel>

          {/* 2. Tax & Bank Billing Preferences */}
          <AdminGlassPanel className="p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E9E0D3] dark:border-slate-800 pb-3">
              <Landmark className="w-4 h-4 text-[#9B4D17] dark:text-amber-400" />
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                GST, PAN &amp; Bank Details (Printed on Quotations)
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={settings.general.gstNumber}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            general: { ...s.general, gstNumber: e.target.value.toUpperCase() },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  PAN Number
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={settings.general.panNumber}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            general: { ...s.general, panNumber: e.target.value.toUpperCase() },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={settings.general.bankName}
                  onChange={(e) =>
                    setSettings((s) =>
                      s ? { ...s, general: { ...s.general, bankName: e.target.value } } : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Bank Account Number
                </label>
                <input
                  type="text"
                  value={settings.general.bankAccountNumber}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? { ...s, general: { ...s.general, bankAccountNumber: e.target.value } }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  maxLength={11}
                  value={settings.general.bankIfsc}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            general: { ...s.general, bankIfsc: e.target.value.toUpperCase() },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
            </div>
          </AdminGlassPanel>

          {/* 3. Quotation Defaults */}
          <AdminGlassPanel className="p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E9E0D3] dark:border-slate-800 pb-3">
              <FileText className="w-4 h-4 text-[#9B4D17] dark:text-amber-400" />
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Quotation Defaults &amp; Commercial Terms
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Reference Prefix
                </label>
                <input
                  type="text"
                  value={settings.quotation.referencePrefix}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            quotation: { ...s.quotation, referencePrefix: e.target.value },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Default Validity (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={settings.quotation.defaultValidityDays}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            quotation: {
                              ...s.quotation,
                              defaultValidityDays: Math.max(1, Number(e.target.value) || 15),
                            },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Default GST %
                </label>
                <input
                  type="number"
                  min={0}
                  max={28}
                  step={0.5}
                  value={settings.quotation.defaultGstPercent}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            quotation: {
                              ...s.quotation,
                              defaultGstPercent: Math.max(0, Math.min(28, Number(e.target.value) || 0)),
                            },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Max Items / Request
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.quotation.maxItemsPerRequest}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            quotation: {
                              ...s.quotation,
                              maxItemsPerRequest: Math.max(1, Number(e.target.value) || 25),
                            },
                          }
                        : s
                    )
                  }
                  className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Default Commercial Terms &amp; Conditions
              </label>
              <textarea
                rows={4}
                value={settings.quotation.defaultTermsAndConditions}
                onChange={(e) =>
                  setSettings((s) =>
                    s
                      ? {
                          ...s,
                          quotation: { ...s.quotation, defaultTermsAndConditions: e.target.value },
                        }
                      : s
                  )
                }
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Indicative Pricing Disclaimer
              </label>
              <input
                type="text"
                value={settings.quotation.pricingDisclaimerText}
                onChange={(e) =>
                  setSettings((s) =>
                    s
                      ? {
                          ...s,
                          quotation: { ...s.quotation, pricingDisclaimerText: e.target.value },
                        }
                      : s
                  )
                }
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </AdminGlassPanel>

          {/* 4. Notifications & Catalogue Preferences */}
          <AdminGlassPanel className="p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E9E0D3] dark:border-slate-800 pb-3">
              <Bell className="w-4 h-4 text-[#9B4D17] dark:text-amber-400" />
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Notification &amp; Catalogue Preferences
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                  Operations Alert Email
                </label>
                <input
                  type="email"
                  value={settings.quotation.notificationEmail}
                  onChange={(e) =>
                    setSettings((s) =>
                      s
                        ? {
                            ...s,
                            quotation: { ...s.quotation, notificationEmail: e.target.value },
                          }
                        : s
                    )
                  }
                  placeholder="sales@priyafurniture.example"
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                />
              </div>

              <div className="space-y-2.5 pt-2 text-xs text-[#202735] dark:text-slate-200">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.quotation.notifyOnNewQuotation}
                    onChange={(e) =>
                      setSettings((s) =>
                        s
                          ? {
                              ...s,
                              quotation: {
                                ...s.quotation,
                                notifyOnNewQuotation: e.target.checked,
                              },
                            }
                          : s
                      )
                    }
                    className="accent-[#9B4D17]"
                  />
                  <span>Alert team when a new quotation request is submitted</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.quotation.notifyOnOrderStatusChange}
                    onChange={(e) =>
                      setSettings((s) =>
                        s
                          ? {
                              ...s,
                              quotation: {
                                ...s.quotation,
                                notifyOnOrderStatusChange: e.target.checked,
                              },
                            }
                          : s
                      )
                    }
                    className="accent-[#9B4D17]"
                  />
                  <span>Alert team on order production and dispatch stage changes</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.catalogue.showIndicativeStartingRates}
                    onChange={(e) =>
                      setSettings((s) =>
                        s
                          ? {
                              ...s,
                              catalogue: {
                                ...s.catalogue,
                                showIndicativeStartingRates: e.target.checked,
                              },
                            }
                          : s
                      )
                    }
                    className="accent-[#9B4D17]"
                  />
                  <span>Show indicative starting-from rates on storefront product cards</span>
                </label>
              </div>
            </div>
          </AdminGlassPanel>

          {/* Footer Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#586070] dark:text-slate-400">
              {settings.updatedAtIso
                ? `Last updated ${formatDateTime(settings.updatedAtIso)}`
                : 'Using default Priya Furniture settings until saved.'}
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving Settings...' : 'Save Business Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
