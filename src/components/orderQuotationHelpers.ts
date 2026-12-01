/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CRMPayment, CRMQuotation, Order, Payment, User } from '../types';
import { isUserAuthorized } from '../permissions';
import { formatToDDMMYYYY } from '../utils';
import {
  getLinkedOrdersForQuotation,
  getQuotationValidityInfo,
  parseQuotationDateMs,
  QuotationValidityInfo,
} from './quotationHelpers';

export type InvoicePaymentStatus = 'Paid' | 'Partial' | 'Due';

export interface LinkedPaymentEntry {
  id: string;
  source: 'crm' | 'order';
  amount: number;
  totalAmount: number;
  balanceDue: number;
  date: string;
  method: string;
  reference: string;
}

export interface OrderQuotationAccessSummary {
  quotation: CRMQuotation;
  quotationId: string;
  displayRefId: string;
  /** Exact CRM quotation status preserved from `CRMQuotation.status` (never overridden by payment status) */
  quotationStatus: string;
  rawStatus: string;
  quotationAmount: number;
  creationDate: string;
  validityDate: string;
  validityInfo: QuotationValidityInfo;
  itemsCount: number;

  // Linked Invoice details (populated only when an invoice exists on the CRM quotation / linked payments)
  isInvoiceGenerated: boolean;
  invoiceRef: string;
  invoiceNoLabel: string | null;
  invoiceAmount: number;
  receivedAmount: number;
  balanceAmount: number;
  invoiceDate: string;
  paymentStatus: InvoicePaymentStatus | null;
  linkedOrders: Order[];
  linkedPayments: LinkedPaymentEntry[];
}

/**
 * Only roles with CRM access (`super_admin`, `admin`, `manager`, or explicit `crm` grant)
 * are permitted to inspect quotation and invoice financial figures and CRM documents.
 * Workshop artisans (carpenter, polish_person, qc_staff, cnc_*, wood_tab_manager) must never
 * see admin/manager-restricted financial amounts.
 */
export function canUserViewOrderFinancials(user?: User | null): boolean {
  return isUserAuthorized(user, 'crm');
}

function isSoftDeletedQuotation(q: CRMQuotation | null | undefined): boolean {
  if (!q) return true;
  const anyQ = q as unknown as Record<string, unknown>;
  if (
    anyQ.deleted === true ||
    anyQ.isDeleted === true ||
    anyQ.is_deleted === true ||
    Boolean(anyQ.deletedAt) ||
    Boolean(anyQ.deleted_at) ||
    anyQ.isActive === false ||
    anyQ.is_active === false
  ) {
    return true;
  }
  const upperStatus = String(q.status || '').trim().toUpperCase();
  return upperStatus === 'DELETED' || upperStatus === 'VOID' || upperStatus === 'CANCELLED';
}

function deriveQuotationIdsFromOrderId(orderId?: string): string[] {
  const clean = (orderId || '').trim();
  if (!clean) return [];
  const upper = clean.toUpperCase();
  if (!upper.startsWith('ORD')) return [];

  const qtDirect = `QT${clean.slice(3)}`;
  const candidates = [qtDirect];

  // Multi-item quotation orders use `${quoteId.replace('QT', 'ORD')}-${idx + 1}` or `-${itemId}`
  const lastDash = qtDirect.lastIndexOf('-');
  if (lastDash > 3) {
    const suffix = qtDirect.slice(lastDash + 1);
    const prefix = qtDirect.slice(0, lastDash);
    if (/^\d+$/.test(suffix) || /^item_/i.test(suffix)) {
      candidates.push(prefix);
    }
    const qtPatternMatch = qtDirect.match(/^(QT-\d{2,4}-\d{2}-\d+)/i);
    if (qtPatternMatch && qtPatternMatch[1]) {
      candidates.push(qtPatternMatch[1]);
    }
  }

  return Array.from(new Set(candidates));
}

function extractQuotationTokensFromNotes(notes?: string): string[] {
  if (!notes) return [];
  const matches = notes.match(/\bQT-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/gi);
  if (!matches) return [];
  return Array.from(new Set(matches.map((m) => m.trim())));
}

/**
 * Extracts unique document reference IDs from an Order strictly via document references
 * (`quotation_ref`, `parent_order_id`, deterministic `ORD`->`QT` IDs, sibling parent orders,
 * and explicit `QT-...` reference tokens in `special_notes`).
 * NEVER uses customer name or phone number for matching.
 */
export function extractUniqueQuotationRefsFromOrder(
  order: Order,
  allOrders: Order[] = []
): string[] {
  if (!order) return [];

  const refs: string[] = [];
  const seenUpper = new Set<string>();

  const pushRef = (val?: string | null) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    const upper = trimmed.toUpperCase();
    if (!seenUpper.has(upper)) {
      seenUpper.add(upper);
      refs.push(trimmed);
    }
  };

  pushRef(order.quotation_ref);
  pushRef(order.parent_order_id);

  // If parent_order_id points to a parent/sibling Order, inherit its unique quotation_ref
  if (order.parent_order_id && Array.isArray(allOrders) && allOrders.length > 0) {
    const parentTarget = order.parent_order_id.trim();
    for (const candidate of allOrders) {
      if (!candidate) continue;
      if (
        candidate.id === parentTarget ||
        (candidate.parent_order_id && candidate.parent_order_id.trim() === parentTarget)
      ) {
        pushRef(candidate.quotation_ref);
      }
    }
  }

  for (const derived of deriveQuotationIdsFromOrderId(order.id)) {
    pushRef(derived);
  }

  for (const token of extractQuotationTokensFromNotes(order.special_notes)) {
    pushRef(token);
  }

  return refs;
}

/**
 * Finds all matching CRMQuotation records for a production Order using unique document references only.
 * Preserves multiple linked quotations in priority order without creating or overwriting records.
 */
export function findLinkedQuotationsForOrder(
  order: Order,
  crmQuotations: CRMQuotation[] = [],
  allOrders: Order[] = []
): CRMQuotation[] {
  if (!order || !Array.isArray(crmQuotations) || crmQuotations.length === 0) return [];

  const candidateRefs = extractUniqueQuotationRefsFromOrder(order, allOrders);
  const candidateRefUpperSet = new Set(candidateRefs.map((r) => r.toUpperCase()));

  const directRef = (order.quotation_ref || '').trim().toUpperCase();
  const parentRef = (order.parent_order_id || '').trim().toUpperCase();
  const derivedOrderUpperSet = new Set(
    deriveQuotationIdsFromOrderId(order.id).map((id) => id.toUpperCase())
  );

  const matched: Array<{ quote: CRMQuotation; score: number }> = [];
  const seenIds = new Set<string>();

  for (const quote of crmQuotations) {
    if (isSoftDeletedQuotation(quote)) continue;
    const qId = (quote.id || '').trim();
    if (!qId) continue;
    const qIdUpper = qId.toUpperCase();
    if (seenIds.has(qIdUpper)) continue;

    let score = 0;

    if (directRef && qIdUpper === directRef) {
      score = 100;
    } else if (parentRef && qIdUpper === parentRef) {
      score = 90;
    } else if (derivedOrderUpperSet.has(qIdUpper)) {
      score = 80;
    } else if (candidateRefUpperSet.has(qIdUpper)) {
      score = 70;
    } else {
      const quoteLinkedOrders = getLinkedOrdersForQuotation(quote, [order]);
      if (quoteLinkedOrders.some((o) => o.id === order.id)) {
        score = 60;
      }
    }

    if (score > 0) {
      seenIds.add(qIdUpper);
      matched.push({ quote, score });
    }
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return parseQuotationDateMs(b.quote.created_at) - parseQuotationDateMs(a.quote.created_at);
  });

  return matched.map((m) => m.quote);
}

/**
 * Maps CRMQuotation.status directly to CRM Quotations Management display semantics
 * without ever deriving/overriding it from payment status or validity dates.
 */
export function getExactCRMQuotationStatusLabel(quote: CRMQuotation): string {
  const raw = String(quote.status || '').trim();
  if (!raw) return 'Draft';
  const upper = raw.toUpperCase();

  if (upper === 'INVOICED') return 'Invoiced';
  if (upper === 'APPROVED') return 'Approved';
  if (upper === 'SENT') return 'Sent';
  if (upper === 'DRAFT') return 'Draft';
  if (upper === 'REJECTED') return 'Rejected';
  if (upper === 'EXPIRED') return 'Expired';
  return raw;
}

export function buildOrderQuotationAccessSummary(
  quotation: CRMQuotation,
  order: Order,
  allOrders: Order[] = [],
  crmPayments: CRMPayment[] = [],
  payments: Payment[] = [],
  nowDate: Date = new Date()
): OrderQuotationAccessSummary {
  const qId = (quotation.id || '').trim();
  const displayRefId = qId.toUpperCase().startsWith('QT-') ? qId : `QT-${qId}`;

  const linkedOrders = getLinkedOrdersForQuotation(
    quotation,
    allOrders.length > 0 ? allOrders : [order]
  );
  const linkedOrderIdSet = new Set<string>([order.id, ...linkedOrders.map((o) => o.id)]);

  // Collect all unique CRM & Order payment records linked via quotation ID or linked order IDs
  const linkedPayments: LinkedPaymentEntry[] = [];
  const seenPaymentKeys = new Set<string>();

  for (const cp of crmPayments || []) {
    if (!cp) continue;
    const cpOrderId = (cp.order_id || '').trim();
    const matchesQuote =
      cp.id === `pay_${qId}` ||
      cpOrderId === qId ||
      (cpOrderId !== '' && linkedOrderIdSet.has(cpOrderId));
    if (!matchesQuote) continue;

    const key = `crm:${cp.id}`;
    if (seenPaymentKeys.has(key)) continue;
    seenPaymentKeys.add(key);

    linkedPayments.push({
      id: cp.id,
      source: 'crm',
      amount: Math.max(0, Number(cp.advance_paid) || 0),
      totalAmount: Math.max(0, Number(cp.total_amount) || 0),
      balanceDue: Math.max(0, Number(cp.balance_due) || 0),
      date: cp.payment_date || '',
      method: cp.payment_method || 'UPI',
      reference: cp.transaction_id || cp.order_id || qId,
    });
  }

  for (const p of payments || []) {
    if (!p) continue;
    const pOrderId = (p.order_id || '').trim();
    const matchesOrder = pOrderId === qId || (pOrderId !== '' && linkedOrderIdSet.has(pOrderId));
    if (!matchesOrder) continue;

    const key = `order:${p.id}`;
    if (seenPaymentKeys.has(key)) continue;
    seenPaymentKeys.add(key);

    const anyP = p as unknown as Record<string, unknown>;
    const amt = Math.max(0, Number(p.advance_paid) || Number(anyP.amount) || 0);
    const tot = Math.max(0, Number(p.total_amount) || 0);
    const bal =
      p.balance_due !== undefined
        ? Math.max(0, Number(p.balance_due))
        : Math.max(0, tot - amt);

    linkedPayments.push({
      id: p.id,
      source: 'order',
      amount: amt,
      totalAmount: tot,
      balanceDue: bal,
      date: p.payment_date || String(anyP.date || ''),
      method: p.payment_mode || 'cash',
      reference: p.order_id,
    });
  }

  const crmPaidSum = linkedPayments
    .filter((lp) => lp.source === 'crm')
    .reduce((sum, lp) => sum + lp.amount, 0);
  const orderPaidSum = linkedPayments
    .filter((lp) => lp.source === 'order')
    .reduce((sum, lp) => sum + lp.amount, 0);
  const quoteReceived = Math.max(
    0,
    Number(quotation.received_amount) ||
      Number((quotation as unknown as Record<string, unknown>).receivedAmount) ||
      0
  );

  const quotationAmount = Math.max(0, Number(quotation.totalAmount) || 0);
  const receivedAmount = Math.max(quoteReceived, crmPaidSum, orderPaidSum);
  const balanceAmount = Math.max(0, quotationAmount - receivedAmount);

  const validityInfo = getQuotationValidityInfo(quotation, nowDate);
  const rawStatus = String(quotation.status || 'Draft').trim() || 'Draft';
  const rawUpperStatus = rawStatus.toUpperCase();
  const quotationStatus = getExactCRMQuotationStatusLabel(quotation);

  // Invoice exists in CRM when status is INVOICED/Invoiced, quotation received_amount > 0,
  // a CRM payment record is linked to the quotation, or an Approved quotation has recorded order payments.
  const hasCrmPaymentEntry = linkedPayments.some((lp) => lp.source === 'crm');
  const isInvoiceGenerated =
    rawUpperStatus === 'INVOICED' ||
    quoteReceived > 0 ||
    hasCrmPaymentEntry ||
    (rawUpperStatus === 'APPROVED' && orderPaidSum > 0);

  const paymentStatus: InvoicePaymentStatus | null = !isInvoiceGenerated
    ? null
    : quotationAmount > 0 && balanceAmount <= 0
    ? 'Paid'
    : receivedAmount > 0
    ? 'Partial'
    : 'Due';

  const latestPaymentDate =
    linkedPayments
      .map((lp) => lp.date)
      .filter(Boolean)
      .sort()
      .pop() || quotation.created_at;

  const hasExplicitDocNo =
    quotation.estimateNo !== undefined &&
    quotation.estimateNo !== null &&
    String(quotation.estimateNo).trim() !== '' &&
    !Number.isNaN(Number(quotation.estimateNo));

  return {
    quotation,
    quotationId: qId,
    displayRefId,
    quotationStatus,
    rawStatus,
    quotationAmount,
    creationDate: formatToDDMMYYYY(quotation.created_at) || '—',
    validityDate: formatToDDMMYYYY(quotation.validUntil) || '—',
    validityInfo,
    itemsCount: Array.isArray(quotation.items) ? quotation.items.length : 0,

    isInvoiceGenerated,
    invoiceRef: displayRefId,
    invoiceNoLabel: hasExplicitDocNo ? `No. ${quotation.estimateNo}` : null,
    invoiceAmount: quotationAmount,
    receivedAmount,
    balanceAmount,
    invoiceDate: isInvoiceGenerated ? formatToDDMMYYYY(latestPaymentDate) || '—' : '—',
    paymentStatus,
    linkedOrders,
    linkedPayments,
  };
}
