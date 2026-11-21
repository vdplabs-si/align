#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/8b96f5a3a804af53915000ba10b9b8112363338c25e55b7106157ff2083807f7/contract';
import endContract from '../../snapshots/8b96f5a3a804af53915000ba10b9b8112363338c25e55b7106157ff2083807f7/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'agent_device',
        columns: [
          col('agentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('deviceId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publicKeyJwk', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('registeredAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('revokedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['agentId', 'deviceId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'agreement',
        columns: [
          col('buyerApprovedHash', 'character(64)', {
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('hash', 'character(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('sellerApprovedHash', 'character(64)', {
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('terms', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('tradeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'agreement_status_check_d23ac4dd',
            sql`"status" IN ('PENDING', 'AGREED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ai_advice_record',
        columns: [
          col('agreementVersion', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('evidenceRefs', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('modelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('promptVersion', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reasons', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'ai_advice_record_evidenceRefs_elem_not_null_dcf42beb',
            sql`array_position("evidenceRefs", NULL) IS NULL`,
          ),
          checkExpression(
            'ai_advice_record_reasons_elem_not_null_3036d3dd',
            sql`array_position("reasons", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'app_user',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('displayName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'app_user_role_check_e169c677',
            sql`"role" IN ('buyer', 'seller', 'agent', 'reviewer', 'payment_ops')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'audit_entry',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('actorKind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorRole', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('allowed', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('detail', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('id', 'BIGSERIAL', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('target', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'case_entry',
        columns: [
          col('at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('by', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('caseId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('case_entry_kind_check_f0c84119', sql`"kind" IN ('note', 'statement')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'listing',
        columns: [
          col('city', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('currentVersion', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pricePaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('sellerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'listing_private',
        columns: [
          col('listingId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sellerFloorPaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
        ],
        constraints: [primaryKey(['listingId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'listing_version',
        columns: [
          col('accessories', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('condition', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('embedding', 'vector(768)', {
            codecRef: { codecId: 'pg/vector@1', typeParams: { length: 768 } },
          }),
          col('hash', 'character(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('listingId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('photoRefs', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('publishedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('sources', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'listing_version_accessories_elem_not_null_77f12b39',
            sql`array_position("accessories", NULL) IS NULL`,
          ),
          checkExpression(
            'listing_version_photoRefs_elem_not_null_d14123e1',
            sql`array_position("photoRefs", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'offer',
        columns: [
          col('amountPaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('party', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('round', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tradeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('offer_party_check_12d56142', sql`"party" IN ('buyer', 'seller')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ops_alert',
        columns: [
          col('at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'BIGSERIAL', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'order',
        columns: [
          col('agreementHash', 'character(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('buyerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('decision', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('deliveryCity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('doorstepRejectionEligible', 'bool', {
            notNull: true,
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('handback', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('inspection', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('lockedPaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('sellerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('shipment', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tradeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'order_status_check_84ad9fd7',
            sql`"status" IN ('FUNDS_LOCKED', 'DISPATCH_PENDING', 'IN_TRANSIT', 'AGENT_ARRIVED', 'INSPECTION_IN_PROGRESS', 'BUYER_ACCEPTED', 'PAYOUT_PENDING', 'SELLER_PAID', 'CLOSED_ACCEPTED', 'BUYER_REJECTED', 'RETURN_HANDOFF_PENDING', 'RETURN_IN_AGENT_CUSTODY', 'RETURN_IN_TRANSIT', 'REFUND_PENDING', 'REFUNDED', 'CLOSED_RETURNED', 'COURIER_UNAVAILABLE', 'MISROUTED', 'DELIVERY_FAILED', 'AGENT_NO_SHOW', 'INSPECTION_INTERRUPTED', 'ACCEPTANCE_EVIDENCE_INVALID', 'RETURN_EXCEPTION', 'LOST_IN_RETURN', 'PAYOUT_EXCEPTION', 'REFUND_EXCEPTION', 'HUMAN_REVIEW_REQUIRED', 'RECONCILIATION_REQUIRED', 'CANCELLED_BEFORE_DISPATCH')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'order_doorstep',
        columns: [
          col('checkInCodeHash', 'character(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parcelId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['orderId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'order_timeline_entry',
        columns: [
          col('at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'order_timeline_entry_status_check_84ad9fd7',
            sql`"status" IN ('FUNDS_LOCKED', 'DISPATCH_PENDING', 'IN_TRANSIT', 'AGENT_ARRIVED', 'INSPECTION_IN_PROGRESS', 'BUYER_ACCEPTED', 'PAYOUT_PENDING', 'SELLER_PAID', 'CLOSED_ACCEPTED', 'BUYER_REJECTED', 'RETURN_HANDOFF_PENDING', 'RETURN_IN_AGENT_CUSTODY', 'RETURN_IN_TRANSIT', 'REFUND_PENDING', 'REFUNDED', 'CLOSED_RETURNED', 'COURIER_UNAVAILABLE', 'MISROUTED', 'DELIVERY_FAILED', 'AGENT_NO_SHOW', 'INSPECTION_INTERRUPTED', 'ACCEPTANCE_EVIDENCE_INVALID', 'RETURN_EXCEPTION', 'LOST_IN_RETURN', 'PAYOUT_EXCEPTION', 'REFUND_EXCEPTION', 'HUMAN_REVIEW_REQUIRED', 'RECONCILIATION_REQUIRED', 'CANCELLED_BEFORE_DISPATCH')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'provider_event',
        columns: [
          col('appliedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('eventId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payloadHash', 'character(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/char@1', typeParams: { length: 64 } },
          }),
          col('receivedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reference', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['eventId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'reconciliation_item',
        columns: [
          col('actualPaise', 'int8', { codecRef: { codecId: 'pg/int8number@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('eventId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('expectedPaise', 'int8', { codecRef: { codecId: 'pg/int8number@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('orderId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('resolvedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('walletId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'review_case',
        columns: [
          col('assignedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('assigneeId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('buyerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('openedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('openedBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('resolution', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('sellerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'review_case_kind_check_0c261a86',
            sql`"kind" IN ('dispute', 'reconciliation')`,
          ),
          checkExpression(
            'review_case_status_check_202f220e',
            sql`"status" IN ('OPEN', 'ASSIGNED', 'RESOLVED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'settlement',
        columns: [
          col('amountPaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('confirmedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('providerRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('requestedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('stale', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [
          primaryKey(['orderId', 'kind']),
          checkExpression('settlement_kind_check_3682c163', sql`"kind" IN ('PAYOUT', 'REFUND')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'trade',
        columns: [
          col('agreedPricePaise', 'int8', { codecRef: { codecId: 'pg/int8number@1' } }),
          col('buyerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('listingId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('listingPricePaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('sellerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'trade_status_check_ad889c4b',
            sql`"status" IN ('OPEN', 'AGREED', 'DECLINED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'trade_private_limit',
        columns: [
          col('limitPaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('party', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tradeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['tradeId', 'party']),
          checkExpression(
            'trade_private_limit_party_check_12d56142',
            sql`"party" IN ('buyer', 'seller')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'wallet',
        columns: [
          col('availablePaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('creditedTotalPaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ownerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('topups', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'wallet_allocation',
        columns: [
          col('lockedPaise', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('orderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payoutRequested', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('refundConfirmedPaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('refundRequested', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('sellerPaidPaise', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('walletId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['walletId', 'orderId']),
          checkExpression(
            'wallet_allocation_status_check_a45a5cd9',
            sql`"status" IN ('LOCKED', 'PAYOUT_PENDING', 'SELLER_PAID', 'PAYOUT_EXCEPTION', 'REFUND_PENDING', 'REFUNDED', 'REFUND_EXCEPTION', 'RECONCILIATION_REQUIRED')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'agreement',
        constraint: 'agreement_tradeId_version_key',
        columns: ['tradeId', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'listing_version',
        constraint: 'listing_version_listingId_version_key',
        columns: ['listingId', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'offer',
        constraint: 'offer_tradeId_round_key',
        columns: ['tradeId', 'round'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'order',
        constraint: 'order_tradeId_key',
        columns: ['tradeId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'order_timeline_entry',
        constraint: 'order_timeline_entry_orderId_version_key',
        columns: ['orderId', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'settlement',
        constraint: 'settlement_idempotencyKey_key',
        columns: ['idempotencyKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'wallet',
        constraint: 'wallet_ownerId_key',
        columns: ['ownerId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'wallet_allocation',
        constraint: 'wallet_allocation_orderId_key',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'agreement',
        index: 'agreement_tradeId_idx_448002f6',
        columns: ['tradeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_advice_record',
        index: 'ai_advice_record_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_entry',
        index: 'audit_entry_target_idx_54956398',
        columns: ['target'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'case_entry',
        index: 'case_entry_caseId_idx_f7093793',
        columns: ['caseId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'listing',
        index: 'listing_sellerId_idx_d71255f2',
        columns: ['sellerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'listing_version',
        index: 'listing_version_listingId_idx_953decda',
        columns: ['listingId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'offer',
        index: 'offer_tradeId_idx_448002f6',
        columns: ['tradeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ops_alert',
        index: 'ops_alert_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'order',
        index: 'order_buyerId_idx_80be0de9',
        columns: ['buyerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'order',
        index: 'order_sellerId_idx_d71255f2',
        columns: ['sellerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'order',
        index: 'order_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'order_timeline_entry',
        index: 'order_timeline_entry_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reconciliation_item',
        index: 'reconciliation_item_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'review_case',
        index: 'review_case_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'review_case',
        index: 'review_case_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'trade',
        index: 'trade_buyerId_idx_80be0de9',
        columns: ['buyerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'trade',
        index: 'trade_listingId_idx_953decda',
        columns: ['listingId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'trade',
        index: 'trade_sellerId_idx_d71255f2',
        columns: ['sellerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'trade_private_limit',
        index: 'trade_private_limit_tradeId_idx_448002f6',
        columns: ['tradeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'wallet_allocation',
        index: 'wallet_allocation_walletId_idx_2e003173',
        columns: ['walletId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'agreement',
        foreignKey: {
          name: 'agreement_tradeId_fkey',
          columns: ['tradeId'],
          references: { schema: 'public', table: 'trade', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'case_entry',
        foreignKey: {
          name: 'case_entry_caseId_fkey',
          columns: ['caseId'],
          references: { schema: 'public', table: 'review_case', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'listing',
        foreignKey: {
          name: 'listing_sellerId_fkey',
          columns: ['sellerId'],
          references: { schema: 'public', table: 'app_user', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'listing_private',
        foreignKey: {
          name: 'listing_private_listingId_fkey',
          columns: ['listingId'],
          references: { schema: 'public', table: 'listing', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'listing_version',
        foreignKey: {
          name: 'listing_version_listingId_fkey',
          columns: ['listingId'],
          references: { schema: 'public', table: 'listing', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'offer',
        foreignKey: {
          name: 'offer_tradeId_fkey',
          columns: ['tradeId'],
          references: { schema: 'public', table: 'trade', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'order_doorstep',
        foreignKey: {
          name: 'order_doorstep_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'order', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'order_timeline_entry',
        foreignKey: {
          name: 'order_timeline_entry_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'order', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'trade',
        foreignKey: {
          name: 'trade_listingId_fkey',
          columns: ['listingId'],
          references: { schema: 'public', table: 'listing', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'trade_private_limit',
        foreignKey: {
          name: 'trade_private_limit_tradeId_fkey',
          columns: ['tradeId'],
          references: { schema: 'public', table: 'trade', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'wallet_allocation',
        foreignKey: {
          name: 'wallet_allocation_walletId_fkey',
          columns: ['walletId'],
          references: { schema: 'public', table: 'wallet', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
