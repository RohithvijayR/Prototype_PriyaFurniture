import { useState, useRef, useEffect, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, CheckCircle2, Plus, Trash2, ArrowRight, Loader2, FileText } from 'lucide-react';
import {
  CATALOGUE_CONTACT,
  CATEGORIES,
} from '../data/catalogue';
import { useAuth } from '../contexts/AuthContext';
import { useCatalogue } from '../contexts/CatalogueContext';
import { EDITORIAL_EASE } from '../components/MotionPrimitives';
import { isFirebaseConfigured } from '../lib/firebase/config';
import { QuoteServiceError } from '../lib/firebase/errors';
import {
  createQuoteSubmissionMeta,
  submitQuoteRequest,
} from '../services/quoteService';
import {
  QUOTE_LIMITS,
  QUOTE_PATTERNS,
  QuoteFormDraftInput,
  QuoteItemDraftInput,
  QuoteSubmissionMeta,
} from '../types/quote';
import {
  CUSTOM_PRODUCT_KEY,
  createInitialQuoteItem,
  extractExplicitDimensions,
} from '../utils/quotePrefill';

type QuoteItemDraft = QuoteItemDraftInput;
type QuoteFormState = QuoteFormDraftInput;

interface FormErrors {
  organisationName?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  deliveryLocation?: string;
  additionalRequirements?: string;
  items?: Record<string, { productSlug?: string; quantity?: string }>;
}

interface SubmittedQuote {
  quoteId: string;
  referenceId: string;
  submittedAt: string;
  userId: string | null;
  data: QuoteFormState;
}

export function QuoteRequestPage() {
  const [searchParams] = useSearchParams();
  const prefersReducedMotion = useReducedMotion();
  const { user, profile } = useAuth();
  const { products, getProductBySlug } = useCatalogue();

  const buildInitialItemFromSearchParams = (params: URLSearchParams): QuoteItemDraft =>
    createInitialQuoteItem(
      {
        product: params.get('product'),
        category: params.get('category'),
        qty: params.get('qty'),
        finish: params.get('finish'),
      },
      products,
      CATEGORIES
    );

  const getProductDisplayName = (slug: string): string => {
    if (slug === CUSTOM_PRODUCT_KEY) {
      return 'Custom / Other Category Furniture Requirement';
    }
    const found = getProductBySlug(slug);
    return found
      ? `${found.categoryLabel} · ${found.productCode} — ${found.name}`
      : 'Unspecified Item';
  };

  const [form, setForm] = useState<QuoteFormState>(() => ({
    organisationName: '',
    contactPerson: '',
    phone: '',
    email: '',
    deliveryLocation: '',
    additionalRequirements: '',
    items: [buildInitialItemFromSearchParams(searchParams)],
  }));

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState<SubmittedQuote | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Synchronous ref guards prevent double-click races and provide idempotent document IDs on retries.
  const isSubmittingRef = useRef(false);
  const submissionMetaRef = useRef<QuoteSubmissionMeta>(createQuoteSubmissionMeta());
  const prefilledForUidRef = useRef<string | null>(null);
  const lastAppliedSearchRef = useRef<string>(searchParams.toString());
  const hasUserModifiedItemsRef = useRef<boolean>(false);
  const firebaseAvailable = isFirebaseConfigured();

  // Apply updated URL query parameters only when navigating to a new query string
  // before the user has manually modified any item row.
  useEffect(() => {
    const currentSearch = searchParams.toString();
    if (currentSearch === lastAppliedSearchRef.current) return;
    lastAppliedSearchRef.current = currentSearch;
    if (hasUserModifiedItemsRef.current) return;

    setForm((prev) => ({
      ...prev,
      items: [buildInitialItemFromSearchParams(searchParams)],
    }));
  }, [searchParams]);

  // Gently prefill blank contact fields from the signed-in customer profile without overwriting user input.
  useEffect(() => {
    if (!user) {
      prefilledForUidRef.current = null;
      return;
    }
    const uidKey = `${user.uid}:${profile ? 'profile' : 'auth'}`;
    if (prefilledForUidRef.current === uidKey) return;
    prefilledForUidRef.current = uidKey;

    const preferredAddress = profile?.shippingAddress ?? profile?.billingAddress ?? null;
    const defaultLocation = preferredAddress
      ? [preferredAddress.city, preferredAddress.state].filter(Boolean).join(', ')
      : '';

    setForm((prev) => ({
      ...prev,
      organisationName: prev.organisationName || profile?.organizationName || '',
      contactPerson: prev.contactPerson || profile?.displayName || user.displayName || '',
      phone: prev.phone || profile?.phoneNumber || '',
      email: prev.email || profile?.email || user.email || '',
      deliveryLocation: prev.deliveryLocation || defaultLocation,
    }));
  }, [user, profile]);

  const updateField = <K extends keyof Omit<QuoteFormState, 'items'>>(
    field: K,
    value: QuoteFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (submitError) setSubmitError(null);
    if (errors[field as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const updateItem = (itemId: string, patch: Partial<QuoteItemDraft>) => {
    hasUserModifiedItemsRef.current = true;
    if (submitError) setSubmitError(null);
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const next = { ...item, ...patch };
        if (patch.productSlug !== undefined) {
          const matched = getProductBySlug(patch.productSlug);
          if (matched) {
            next.dimensions = extractExplicitDimensions(matched);
            if (!next.quantity || parseInt(next.quantity, 10) < 1) {
              next.quantity = '1';
            }
          } else {
            next.dimensions = '';
          }
        }
        return next;
      }),
    }));

    if (errors.items?.[itemId]) {
      setErrors((prev) => {
        if (!prev.items) return prev;
        const copy = { ...prev.items };
        delete copy[itemId];
        return { ...prev, items: copy };
      });
    }
  };

  const addItem = () => {
    hasUserModifiedItemsRef.current = true;
    setForm((prev) => {
      if (prev.items.length >= QUOTE_LIMITS.MAX_ITEMS) return prev;
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            id: `item-${Date.now()}-${prev.items.length + 1}`,
            productSlug: '',
            quantity: '1',
            dimensions: '',
            materialFinish: '',
          },
        ],
      };
    });
  };

  const removeItem = (itemId: string) => {
    hasUserModifiedItemsRef.current = true;
    setForm((prev) => {
      if (prev.items.length <= 1) return prev;
      return {
        ...prev,
        items: prev.items.filter((item) => item.id !== itemId),
      };
    });
  };

  const validate = (): FormErrors => {
    const nextErrors: FormErrors = {};

    const org = form.organisationName.trim();
    if (!org) {
      nextErrors.organisationName = 'Please enter your organisation, salon, or company name.';
    } else if (org.length > QUOTE_LIMITS.ORGANISATION_MAX) {
      nextErrors.organisationName = `Organisation name must be ${QUOTE_LIMITS.ORGANISATION_MAX} characters or fewer.`;
    }

    const contact = form.contactPerson.trim();
    if (!contact) {
      nextErrors.contactPerson = 'Please enter the primary contact person.';
    } else if (contact.length > QUOTE_LIMITS.CONTACT_PERSON_MAX) {
      nextErrors.contactPerson = `Contact person must be ${QUOTE_LIMITS.CONTACT_PERSON_MAX} characters or fewer.`;
    }

    const phone = form.phone.trim();
    const digitsOnly = phone.replace(/\D/g, '');
    if (!phone) {
      nextErrors.phone = 'Please provide a contact telephone number.';
    } else if (
      digitsOnly.length < QUOTE_LIMITS.PHONE_MIN ||
      phone.length > QUOTE_LIMITS.PHONE_MAX ||
      !QUOTE_PATTERNS.PHONE.test(phone)
    ) {
      nextErrors.phone =
        'Please enter a valid telephone number (at least 7 digits; numbers, +, spaces, hyphens, or parentheses only).';
    }

    const email = form.email.trim();
    if (!email) {
      nextErrors.email = 'Please enter an email address.';
    } else if (
      email.length > QUOTE_LIMITS.EMAIL_MAX ||
      !QUOTE_PATTERNS.EMAIL.test(email)
    ) {
      nextErrors.email = 'Please enter a valid email address.';
    }

    const location = form.deliveryLocation.trim();
    if (!location || location.length < QUOTE_LIMITS.DELIVERY_LOCATION_MIN) {
      nextErrors.deliveryLocation = 'Please enter the project delivery city or site location.';
    } else if (location.length > QUOTE_LIMITS.DELIVERY_LOCATION_MAX) {
      nextErrors.deliveryLocation = `Delivery location must be ${QUOTE_LIMITS.DELIVERY_LOCATION_MAX} characters or fewer.`;
    }

    if (form.additionalRequirements.trim().length > QUOTE_LIMITS.ADDITIONAL_NOTES_MAX) {
      nextErrors.additionalRequirements = `Additional notes must be ${QUOTE_LIMITS.ADDITIONAL_NOTES_MAX} characters or fewer.`;
    }

    const itemErrors: Record<string, { productSlug?: string; quantity?: string }> = {};
    form.items.forEach((item) => {
      const entryErr: { productSlug?: string; quantity?: string } = {};
      if (!item.productSlug) {
        entryErr.productSlug = 'Please select a catalogue model or custom specification.';
      }
      const qtyNum = parseInt(item.quantity, 10);
      if (
        !item.quantity.trim() ||
        Number.isNaN(qtyNum) ||
        qtyNum < QUOTE_LIMITS.MIN_QUANTITY ||
        qtyNum > QUOTE_LIMITS.MAX_QUANTITY
      ) {
        entryErr.quantity = `Enter a quantity between ${QUOTE_LIMITS.MIN_QUANTITY} and ${QUOTE_LIMITS.MAX_QUANTITY} units.`;
      }
      if (entryErr.productSlug || entryErr.quantity) {
        itemErrors[item.id] = entryErr;
      }
    });

    if (Object.keys(itemErrors).length > 0) {
      nextErrors.items = itemErrors;
    }

    return nextErrors;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmitError(null);
      window.scrollTo({ top: 180, behavior: 'smooth' });
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await submitQuoteRequest(form, submissionMetaRef.current, products);
      setSubmitted({
        quoteId: result.quoteId,
        referenceId: result.referenceId,
        submittedAt: result.submittedAt,
        userId: result.userId,
        data: form,
      });
      // Rotate submission metadata so any future request gets a fresh document ID.
      submissionMetaRef.current = createQuoteSubmissionMeta();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      const message =
        error instanceof QuoteServiceError
          ? error.message
          : 'We could not submit your quotation request right now. Your form details are preserved—please try again or call our sales desk.';
      setSubmitError(message);
      window.scrollTo({ top: 180, behavior: 'smooth' });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleNewRequest = () => {
    setSubmitted(null);
    setErrors({});
    setSubmitError(null);
    submissionMetaRef.current = createQuoteSubmissionMeta();
    const preferredAddress = profile?.shippingAddress ?? profile?.billingAddress ?? null;
    const defaultLocation = preferredAddress
      ? [preferredAddress.city, preferredAddress.state].filter(Boolean).join(', ')
      : '';
    setForm({
      organisationName: profile?.organizationName || '',
      contactPerson: profile?.displayName || user?.displayName || '',
      phone: profile?.phoneNumber || '',
      email: profile?.email || user?.email || '',
      deliveryLocation: defaultLocation,
      additionalRequirements: '',
      items: [createInitialQuoteItem({}, products, CATEGORIES)],
    });
  };

  if (submitted) {
    return (
      <main className="bg-[#F5F0E8] min-h-[82vh] pt-28 sm:pt-32 lg:pt-36 pb-20">
        <div className="max-w-3xl mx-auto px-5 sm:px-8">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
            className="bg-white border border-[#D9CBB8] rounded-3xl p-8 sm:p-12 shadow-[0_20px_48px_-24px_rgba(32,39,53,0.14)]"
          >
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#9B4D17] mb-4">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <span>Quotation Request Confirmed</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-medium text-[#202735] leading-tight mb-4">
              Thank you, {submitted.data.contactPerson}.
            </h1>
            <p className="text-base text-[#586070] leading-relaxed mb-8">
              Your quotation inquiry for{' '}
              <span className="font-medium text-[#202735]">
                {submitted.data.organisationName}
              </span>{' '}
              has been recorded. Our sales desk will review your selected catalogue models,
              color preferences, and quantities and respond with an itemized factory quotation.
            </p>

            {/* Reference Summary */}
            <div className="rounded-2xl bg-[#F5F0E8] border border-[#D9CBB8]/80 p-5 mb-8 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-[#586070] mb-0.5">Reference Number</p>
                <p className="font-mono font-medium text-[#202735] tabular-nums">
                  {submitted.referenceId}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#586070] mb-0.5">Date Logged</p>
                <p className="font-mono text-[#202735] tabular-nums">{submitted.submittedAt}</p>
              </div>
              <div>
                <p className="text-xs text-[#586070] mb-0.5">Delivery Location</p>
                <p className="text-[#202735]">{submitted.data.deliveryLocation}</p>
              </div>
            </div>

            {/* Itemized Schedule */}
            <div className="mb-8">
              <h2 className="font-display text-xl font-medium text-[#202735] mb-4">
                Requested Furniture Schedule
              </h2>
              <div className="divide-y divide-[#EAE1D3] border-y border-[#EAE1D3]">
                {submitted.data.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-sm"
                  >
                    <div className="space-y-1">
                      <p className="font-medium text-[#202735]">
                        {idx + 1}. {getProductDisplayName(item.productSlug)}
                      </p>
                      <p className="text-xs text-[#586070]">
                        Dimensions: {item.dimensions || 'Standard / Confirm on quote'} · Color /
                        Finish: {item.materialFinish || 'As shown / Confirm on quote'}
                      </p>
                    </div>
                    <span className="font-mono text-sm text-[#202735] tabular-nums shrink-0">
                      Qty: {item.quantity}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Contact Summary */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pb-8 border-b border-[#EAE1D3] mb-8">
              <div>
                <dt className="text-xs text-[#586070] mb-0.5">Email Address</dt>
                <dd className="text-[#202735]">{submitted.data.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#586070] mb-0.5">Telephone</dt>
                <dd className="font-mono text-[#202735] tabular-nums">{submitted.data.phone}</dd>
              </div>
              {submitted.data.additionalRequirements.trim() && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#586070] mb-0.5">Additional Notes</dt>
                  <dd className="text-[#202735] leading-relaxed">
                    {submitted.data.additionalRequirements}
                  </dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap items-center gap-3.5">
              {submitted.userId && (
                <Link
                  to={`/quotations/${submitted.quoteId}`}
                  className="group inline-flex items-center gap-2 px-6 py-3 text-sm font-medium rounded-full bg-[#9B4D17] text-white hover:bg-[#7E3D10] transition-colors"
                >
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  <span>View in My Quotations</span>
                  <ArrowRight
                    className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              )}
              <Link
                to="/catalogue"
                className="group inline-flex items-center gap-2 px-6 py-3 text-sm font-medium rounded-full bg-[#202735] text-white hover:bg-[#2E3647] transition-colors"
              >
                <span>Return to Catalogue</span>
                <ArrowRight
                  className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
              <button
                type="button"
                onClick={handleNewRequest}
                className="px-6 py-3 text-sm font-medium rounded-full text-[#202735] border border-[#D9CBB8] hover:border-[#202735] transition-colors cursor-pointer"
              >
                Submit Another Request
              </button>
            </div>
          </motion.div>
        </div>
      </main>
    );
  }

  return (
    <main className="bg-white">
      {/* Header */}
      <section className="bg-[#F5F0E8] border-b border-[#D9CBB8]/80 pt-28 sm:pt-32 lg:pt-36 pb-14 lg:pb-18">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <p className="text-sm font-medium text-[#9B4D17] mb-2">B2B Quotation Desk</p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-medium text-[#202735] leading-tight mb-4 max-w-3xl">
            Request a Project Quotation
          </h1>
          <p className="text-base text-[#586070] leading-relaxed max-w-2xl">
            Select from {products.length} models across our {CATEGORIES.length} published
            collections—or specify custom furniture requirements. You can include multiple
            product items, colour preferences, and delivery details in one inquiry.
          </p>
        </div>
      </section>

      {/* Main Form + Sticky Guide */}
      <section className="py-14 lg:py-20">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            {/* Form Column */}
            <form
              onSubmit={handleSubmit}
              noValidate
              aria-busy={isSubmitting}
              className="lg:col-span-8 space-y-12"
            >
              {!firebaseAvailable && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#FAF8F4] border border-[#D9CBB8] p-4 flex items-start gap-3 text-sm text-[#202735]"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[#9B4D17]" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Online quotation storage is currently offline</p>
                    <p className="text-xs mt-0.5 text-[#586070]">
                      You can still review products and prepare your inquiry here, or call our
                      direct sales desk at{' '}
                      <a
                        href={CATALOGUE_CONTACT.mobileHref}
                        className="font-mono font-medium text-[#202735] underline"
                      >
                        {CATALOGUE_CONTACT.mobile}
                      </a>
                      .
                    </p>
                  </div>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FDF4F0] border border-[#9B4D17]/55 p-4 flex items-start gap-3 text-sm text-[#7E3D10]"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-medium">Could not save your quotation request</p>
                    <p className="text-xs text-[#7E3D10]/95 leading-relaxed">{submitError}</p>
                    <p className="text-xs text-[#7E3D10]/90">
                      Need immediate assistance? Call{' '}
                      <a
                        href={CATALOGUE_CONTACT.mobileHref}
                        className="font-mono font-medium underline"
                      >
                        {CATALOGUE_CONTACT.mobile}
                      </a>
                      .
                    </p>
                  </div>
                </div>
              )}

              {Object.keys(errors).length > 0 && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FDF4F0] border border-[#9B4D17]/45 p-4 flex items-start gap-3 text-sm text-[#7E3D10]"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Please review the highlighted fields below.</p>
                    <p className="text-xs mt-0.5 text-[#7E3D10]/90">
                      Ensure all required organisation, contact, and product item fields are
                      completed before submitting your quotation request.
                    </p>
                  </div>
                </div>
              )}

              {/* Section 1: Organisation & Contact Details */}
              <div className="space-y-6">
                <div className="border-b border-[#EAE1D3] pb-3">
                  <h2 className="font-display text-2xl font-medium text-[#202735]">
                    01. Organisation & Contact Details
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div>
                    <label
                      htmlFor="organisationName"
                      className="block text-xs font-medium text-[#202735] mb-2"
                    >
                      Customer / Organisation Name <span className="text-[#9B4D17]">*</span>
                    </label>
                    <input
                      id="organisationName"
                      type="text"
                      maxLength={QUOTE_LIMITS.ORGANISATION_MAX}
                      value={form.organisationName}
                      onChange={(e) => updateField('organisationName', e.target.value)}
                      aria-invalid={Boolean(errors.organisationName)}
                      placeholder="Salon, Spa, Studio, Clinic, or Company Name"
                      className={`w-full px-4 py-3 text-sm rounded-xl bg-white border text-[#202735] placeholder:text-[#586070]/60 transition-colors ${
                        errors.organisationName
                          ? 'border-[#9B4D17]'
                          : 'border-[#D9CBB8] focus:border-[#202735]'
                      }`}
                    />
                    {errors.organisationName && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.organisationName}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="contactPerson"
                      className="block text-xs font-medium text-[#202735] mb-2"
                    >
                      Contact Person <span className="text-[#9B4D17]">*</span>
                    </label>
                    <input
                      id="contactPerson"
                      type="text"
                      maxLength={QUOTE_LIMITS.CONTACT_PERSON_MAX}
                      value={form.contactPerson}
                      onChange={(e) => updateField('contactPerson', e.target.value)}
                      aria-invalid={Boolean(errors.contactPerson)}
                      placeholder="Full name & role"
                      className={`w-full px-4 py-3 text-sm rounded-xl bg-white border text-[#202735] placeholder:text-[#586070]/60 transition-colors ${
                        errors.contactPerson
                          ? 'border-[#9B4D17]'
                          : 'border-[#D9CBB8] focus:border-[#202735]'
                      }`}
                    />
                    {errors.contactPerson && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.contactPerson}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="phone"
                      className="block text-xs font-medium text-[#202735] mb-2"
                    >
                      Phone Number <span className="text-[#9B4D17]">*</span>
                    </label>
                    <input
                      id="phone"
                      type="tel"
                      maxLength={QUOTE_LIMITS.PHONE_MAX}
                      value={form.phone}
                      onChange={(e) => updateField('phone', e.target.value)}
                      aria-invalid={Boolean(errors.phone)}
                      placeholder="+91 90000 00000"
                      className={`w-full px-4 py-3 text-sm font-mono tabular-nums rounded-xl bg-white border text-[#202735] placeholder:font-sans placeholder:text-[#586070]/60 transition-colors ${
                        errors.phone
                          ? 'border-[#9B4D17]'
                          : 'border-[#D9CBB8] focus:border-[#202735]'
                      }`}
                    />
                    {errors.phone && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.phone}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="email"
                      className="block text-xs font-medium text-[#202735] mb-2"
                    >
                      Email Address <span className="text-[#9B4D17]">*</span>
                    </label>
                    <input
                      id="email"
                      type="email"
                      maxLength={QUOTE_LIMITS.EMAIL_MAX}
                      value={form.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      aria-invalid={Boolean(errors.email)}
                      placeholder="Enter your business email"
                      className={`w-full px-4 py-3 text-sm rounded-xl bg-white border text-[#202735] placeholder:text-[#586070]/60 transition-colors ${
                        errors.email
                          ? 'border-[#9B4D17]'
                          : 'border-[#D9CBB8] focus:border-[#202735]'
                      }`}
                    />
                    {errors.email && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{errors.email}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Section 2: Product Items Schedule */}
              <div className="space-y-6">
                <div className="border-b border-[#EAE1D3] pb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-2xl font-medium text-[#202735]">
                    02. Catalogue Models & Quantities ({form.items.length}{' '}
                    {form.items.length === 1 ? 'Item' : 'Items'})
                  </h2>
                  <button
                    type="button"
                    onClick={addItem}
                    disabled={isSubmitting || form.items.length >= QUOTE_LIMITS.MAX_ITEMS}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-full bg-[#F5F0E8] text-[#202735] hover:bg-[#202735] hover:text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {form.items.length >= QUOTE_LIMITS.MAX_ITEMS
                        ? `Maximum ${QUOTE_LIMITS.MAX_ITEMS} Items`
                        : 'Add Another Product'}
                    </span>
                  </button>
                </div>

                <div className="space-y-5">
                  <AnimatePresence initial={false}>
                    {form.items.map((item, idx) => {
                      const itemError = errors.items?.[item.id];

                      return (
                        <motion.div
                          key={item.id}
                          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                          transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                          className="rounded-2xl bg-[#FAF8F4] border border-[#D9CBB8]/80 p-5 sm:p-6 space-y-5"
                        >
                          <div className="flex items-center justify-between gap-4 border-b border-[#EAE1D3] pb-3">
                            <span className="font-mono text-xs text-[#586070] tabular-nums">
                              Line Item 0{idx + 1}
                            </span>
                            {form.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeItem(item.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#586070] hover:text-[#9B4D17] transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
                            <div className="sm:col-span-8">
                              <label
                                htmlFor={`product-${item.id}`}
                                className="block text-xs font-medium text-[#202735] mb-2"
                              >
                                Product Selection <span className="text-[#9B4D17]">*</span>
                              </label>
                              <select
                                id={`product-${item.id}`}
                                value={item.productSlug}
                                onChange={(e) =>
                                  updateItem(item.id, { productSlug: e.target.value })
                                }
                                aria-invalid={Boolean(itemError?.productSlug)}
                                className={`w-full px-4 py-3 text-sm rounded-xl bg-white border text-[#202735] ${
                                  itemError?.productSlug
                                    ? 'border-[#9B4D17]'
                                    : 'border-[#D9CBB8] focus:border-[#202735]'
                                }`}
                              >
                                <option value="">
                                  Select a Priya Furniture catalogue model or custom build...
                                </option>
                                <option value={CUSTOM_PRODUCT_KEY}>
                                  Custom / Other Category Requirement (Office, Hospital, School, etc.)
                                </option>
                                {CATEGORIES.map((category) => {
                                  const categoryProducts = products.filter(
                                    (p) => p.categoryId === category.id
                                  );
                                  if (categoryProducts.length === 0) return null;
                                  return (
                                    <optgroup key={category.id} label={category.name}>
                                      {categoryProducts.map((prod) => (
                                        <option key={prod.slug} value={prod.slug}>
                                          {prod.productCode} — {prod.name}
                                        </option>
                                      ))}
                                    </optgroup>
                                  );
                                })}
                              </select>
                              {itemError?.productSlug && (
                                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                                  <AlertCircle
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{itemError.productSlug}</span>
                                </p>
                              )}
                            </div>

                            <div className="sm:col-span-4">
                              <label
                                htmlFor={`qty-${item.id}`}
                                className="block text-xs font-medium text-[#202735] mb-2"
                              >
                                Quantity (Units) <span className="text-[#9B4D17]">*</span>
                              </label>
                              <input
                                id={`qty-${item.id}`}
                                type="number"
                                min={QUOTE_LIMITS.MIN_QUANTITY}
                                max={QUOTE_LIMITS.MAX_QUANTITY}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, { quantity: e.target.value })
                                }
                                aria-invalid={Boolean(itemError?.quantity)}
                                placeholder="e.g. 5"
                                className={`w-full px-4 py-3 text-sm font-mono tabular-nums rounded-xl bg-white border text-[#202735] ${
                                  itemError?.quantity
                                    ? 'border-[#9B4D17]'
                                    : 'border-[#D9CBB8] focus:border-[#202735]'
                                }`}
                              />
                              {itemError?.quantity && (
                                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                                  <AlertCircle
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{itemError.quantity}</span>
                                </p>
                              )}
                            </div>

                            <div className="sm:col-span-6">
                              <label
                                htmlFor={`dimensions-${item.id}`}
                                className="block text-xs font-medium text-[#202735] mb-2"
                              >
                                Dimensions (Optional)
                              </label>
                              <input
                                id={`dimensions-${item.id}`}
                                type="text"
                                maxLength={QUOTE_LIMITS.DIMENSIONS_MAX}
                                value={item.dimensions}
                                onChange={(e) =>
                                  updateItem(item.id, { dimensions: e.target.value })
                                }
                                placeholder="Leave blank for standard or enter custom size"
                                className="w-full px-4 py-3 text-sm rounded-xl bg-white border border-[#D9CBB8] text-[#202735] placeholder:text-[#586070]/60 focus:border-[#202735]"
                              />
                            </div>

                            <div className="sm:col-span-6">
                              <label
                                htmlFor={`finish-${item.id}`}
                                className="block text-xs font-medium text-[#202735] mb-2"
                              >
                                Color / Upholstery / Finish Preference
                              </label>
                              <input
                                id={`finish-${item.id}`}
                                type="text"
                                maxLength={QUOTE_LIMITS.MATERIAL_FINISH_MAX}
                                value={item.materialFinish}
                                onChange={(e) =>
                                  updateItem(item.id, { materialFinish: e.target.value })
                                }
                                placeholder="e.g., Warm Brown Leatherette, Olive Green, Black"
                                className="w-full px-4 py-3 text-sm rounded-xl bg-white border border-[#D9CBB8] text-[#202735] placeholder:text-[#586070]/60 focus:border-[#202735]"
                              />
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </div>
              </div>

              {/* Section 3: Delivery & Additional Requirements */}
              <div className="space-y-6">
                <div className="border-b border-[#EAE1D3] pb-3">
                  <h2 className="font-display text-2xl font-medium text-[#202735]">
                    03. Delivery & Project Notes
                  </h2>
                </div>

                <div>
                  <label
                    htmlFor="deliveryLocation"
                    className="block text-xs font-medium text-[#202735] mb-2"
                  >
                    Delivery Location (City, State, or Project Site){' '}
                    <span className="text-[#9B4D17]">*</span>
                  </label>
                  <input
                    id="deliveryLocation"
                    type="text"
                    maxLength={QUOTE_LIMITS.DELIVERY_LOCATION_MAX}
                    value={form.deliveryLocation}
                    onChange={(e) => updateField('deliveryLocation', e.target.value)}
                    aria-invalid={Boolean(errors.deliveryLocation)}
                    placeholder="e.g., Chennai, Tamil Nadu / Site Address"
                    className={`w-full px-4 py-3 text-sm rounded-xl bg-white border text-[#202735] placeholder:text-[#586070]/60 transition-colors ${
                      errors.deliveryLocation
                        ? 'border-[#9B4D17]'
                        : 'border-[#D9CBB8] focus:border-[#202735]'
                    }`}
                  />
                  {errors.deliveryLocation && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{errors.deliveryLocation}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="additionalRequirements"
                    className="block text-xs font-medium text-[#202735] mb-2"
                  >
                    Additional Requirements, Timeline, or Customisation Notes
                  </label>
                  <textarea
                    id="additionalRequirements"
                    rows={4}
                    maxLength={QUOTE_LIMITS.ADDITIONAL_NOTES_MAX}
                    value={form.additionalRequirements}
                    onChange={(e) => updateField('additionalRequirements', e.target.value)}
                    aria-invalid={Boolean(errors.additionalRequirements)}
                    placeholder="Share target delivery dates, custom upholstery shades, plumbing or room layout notes, or additional furniture categories..."
                    className="w-full px-4 py-3 text-sm rounded-xl bg-white border border-[#D9CBB8] text-[#202735] placeholder:text-[#586070]/60 focus:border-[#202735] resize-y"
                  />
                  {errors.additionalRequirements && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#9B4D17]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{errors.additionalRequirements}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-[#EAE1D3] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-[#586070]">
                  {user ? (
                    <>
                      Signed in as <span className="font-medium text-[#202735]">{user.email}</span>{' '}
                      — this request will appear in{' '}
                      <Link to="/quotations" className="underline text-[#202735] hover:text-[#9B4D17]">
                        My Quotations
                      </Link>
                      .
                    </>
                  ) : (
                    'Submitting a quotation request carries no purchase obligation.'
                  )}
                </p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="group inline-flex items-center justify-center gap-2.5 px-8 py-3.5 text-sm font-medium rounded-full bg-[#9B4D17] text-white hover:bg-[#7E3D10] transition-all duration-200 shadow-[0_10px_24px_-6px_rgba(155,77,23,0.45)] whitespace-nowrap cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Submitting Quotation Request...</span>
                    </>
                  ) : (
                    <>
                      <span>Submit Quotation Request</span>
                      <ArrowRight
                        className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Right Sidebar: Process & Contact Desk */}
            <aside className="lg:col-span-4 lg:sticky lg:top-28 space-y-6">
              <div className="rounded-3xl bg-[#F5F0E8] border border-[#D9CBB8] p-7 space-y-5">
                <h2 className="font-display text-xl font-medium text-[#202735]">
                  How Quotations Work
                </h2>
                <ol className="space-y-4 text-sm text-[#586070]">
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#9B4D17] tabular-nums mt-0.5">
                      01.
                    </span>
                    <span>
                      Select from {products.length} models across our {CATEGORIES.length} published
                      collections—each organised under its category PF code—or describe custom
                      items.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#9B4D17] tabular-nums mt-0.5">
                      02.
                    </span>
                    <span>
                      Specify quantities, delivery location, and any custom upholstery color or
                      sizing preferences.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-mono text-xs text-[#9B4D17] tabular-nums mt-0.5">
                      03.
                    </span>
                    <span>
                      Our sales team responds with itemized direct-from-factory pricing and
                      delivery timelines.
                    </span>
                  </li>
                </ol>
              </div>

              <div className="rounded-3xl bg-[#202735] text-[#F5F0E8] p-7 space-y-4">
                <h3 className="font-display text-xl font-medium text-white">
                  Direct Sales Desk
                </h3>
                <p className="text-xs text-[#D9CBB8] leading-relaxed">
                  Speak directly with Priya Furniture for bulk orders, upholstery swatch
                  guidance, or additional product catalogues.
                </p>
                <dl className="space-y-3 pt-3 border-t border-white/10 text-xs">
                  <div>
                    <dt className="text-[#D9CBB8]/75 mb-0.5">Catalogue Sales Mobile</dt>
                    <dd className="font-mono text-white tabular-nums">
                      <a
                        href={CATALOGUE_CONTACT.mobileHref}
                        className="hover:text-[#D9CBB8] transition-colors"
                      >
                        {CATALOGUE_CONTACT.mobile}
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#D9CBB8]/75 mb-0.5">Published Catalogue Scope</dt>
                    <dd className="text-[#F5F0E8] tabular-nums">
                      {products.length} models across {CATEGORIES.length} collections
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#D9CBB8]/75 mb-0.5">Quotation Support</dt>
                    <dd className="text-[#F5F0E8]">{CATALOGUE_CONTACT.quotationNote}</dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}
