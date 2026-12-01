import { NextRequest, NextResponse } from 'next/server';
import {
  pickDispatchTargetStatus,
  statusUpdateSucceeded,
  type OrderryStatusRef,
} from '@/modules/despacho/orderry-dispatch-transitions';
import { patchOrderryOrdersStatusesAfterDispatch } from '@/modules/despacho/bodega-inventory';
import { upsertOrderryOrdersFromOrderryApi } from '@/modules/despacho/upsert-orders-after-dispatch';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type AnyRecord = Record<string, unknown>;

async function fetchOrderById(
  baseUrl: string,
  headers: Record<string, string>,
  id: number,
): Promise<AnyRecord | null> {
  const res = await fetch(`${baseUrl}/v2/orders/${id}`, {
    method: 'GET',
    cache: 'no-store',
    headers,
  });
  if (!res.ok) return null;
  const raw = await res.json();
  if (raw?.data && typeof raw.data === 'object') return raw.data as AnyRecord;
  return raw as AnyRecord;
}

function extractOrderStatus(order: AnyRecord | null): { id: number | null; name: string } {
  if (!order) return { id: null, name: '' };
  const statusObj = (
    (order?.status && typeof order.status === 'object' ? order.status : null) ||
    (order?.order_status && typeof order.order_status === 'object' ? order.order_status : null) ||
    (order?.current_status && typeof order.current_status === 'object' ? order.current_status : null)
  ) as { id?: unknown; name?: unknown } | null;

  const id = Number(statusObj?.id ?? order?.status_id ?? order?.order_status_id ?? NaN);
  const name = String(statusObj?.name ?? order?.status ?? order?.status_name ?? '');

  return { id: Number.isFinite(id) ? id : null, name };
}

async function loadStatusCatalog(
  baseUrl: string,
  headers: Record<string, string>,
): Promise<OrderryStatusRef[]> {
  const envStatusId = Number(process.env.ORDERRY_DELIVERED_STATUS_ID || NaN);
  const envStatusName = process.env.ORDERRY_DELIVERED_STATUS_NAME || 'ENTREGADO';
  const envNcStatusId = Number(process.env.ORDERRY_DELIVERED_NC_STATUS_ID || NaN);
  const envNcStatusName = process.env.ORDERRY_DELIVERED_NC_STATUS_NAME || 'ENTREGADO-NOTA DE CREDITO';
  const envStatuses: OrderryStatusRef[] = [];
  if (Number.isFinite(envStatusId) && envStatusId > 0) {
    envStatuses.push({ id: envStatusId, name: envStatusName, source: 'env' });
  }
  if (Number.isFinite(envNcStatusId) && envNcStatusId > 0) {
    envStatuses.push({ id: envNcStatusId, name: envNcStatusName, source: 'env' });
  }
  if (envStatuses.length > 0) {
    return envStatuses;
  }

  const candidates: OrderryStatusRef[] = [];
  const pushCandidate = (idRaw: unknown, nameRaw: unknown, source: string) => {
    const id = Number(idRaw);
    const name = String(nameRaw || '').trim();
    if (Number.isFinite(id) && id > 0 && name) {
      candidates.push({ id, name, source });
    }
  };

  const statusEndpoints = [
    '/v2/orders/statuses',
    '/v2/order-statuses',
    '/v2/statuses',
    '/v2/settings/order-statuses',
  ];
  for (const ep of statusEndpoints) {
    try {
      const res = await fetch(`${baseUrl}${ep}`, { method: 'GET', cache: 'no-store', headers });
      if (!res.ok) continue;
      const body = await res.json();
      const arr =
        (Array.isArray(body) ? body : null) ||
        (Array.isArray(body?.data) ? body.data : null) ||
        (Array.isArray(body?.statuses) ? body.statuses : null) ||
        [];

      for (const item of arr as AnyRecord[]) {
        pushCandidate(item?.id, item?.name ?? item?.title ?? item?.status_name, ep);
      }
    } catch {
      // continue
    }
  }

  for (let page = 1; page <= 3; page += 1) {
    try {
      const ordersRes = await fetch(`${baseUrl}/v2/orders?limit=200&page=${page}`, {
        method: 'GET',
        cache: 'no-store',
        headers,
      });
      if (!ordersRes.ok) break;
      const ordersData = await ordersRes.json();
      const orders: AnyRecord[] = Array.isArray(ordersData?.data) ? ordersData.data : [];
      for (const o of orders) {
        const s = o?.status as AnyRecord | undefined;
        pushCandidate(s?.id, s?.name, `/v2/orders?page=${page}`);
      }
      if (orders.length === 0) break;
    } catch {
      break;
    }
  }

  const uniqueById = new Map<number, OrderryStatusRef>();
  for (const c of candidates) {
    if (!uniqueById.has(c.id)) uniqueById.set(c.id, c);
  }
  const unique = [...uniqueById.values()];
  if (unique.length > 0) return unique;

  return [{ id: 1297299, name: 'ENTREGADO', source: 'fallback' }];
}

async function applyOrderStatusChange(
  baseUrl: string,
  headers: Record<string, string>,
  orderId: number,
  targetStatusId: number,
  targetStatusName: string,
): Promise<{ ok: boolean; detail: string; finalStatusName?: string }> {
  const attempts: Array<{ method: 'POST' | 'PATCH' | 'PUT'; path: string; body: AnyRecord }> = [
    { method: 'POST', path: `/v2/orders/${orderId}/status`, body: { status_id: targetStatusId } },
    { method: 'POST', path: `/v2/orders/${orderId}/status`, body: { order_status_id: targetStatusId } },
    { method: 'POST', path: `/v2/orders/${orderId}/status`, body: { id: targetStatusId } },
    { method: 'PATCH', path: `/v2/orders/${orderId}`, body: { status_id: targetStatusId } },
    { method: 'PATCH', path: `/v2/orders/${orderId}`, body: { status: { id: targetStatusId } } },
    { method: 'PUT', path: `/v2/orders/${orderId}/status`, body: { status_id: targetStatusId } },
  ];

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const res = await fetch(`${baseUrl}${attempt.path}`, {
        method: attempt.method,
        cache: 'no-store',
        headers,
        body: JSON.stringify(attempt.body),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => String(res.status));
        errors.push(`${attempt.method} ${attempt.path} -> ${res.status} ${text.slice(0, 280)}`);
        continue;
      }

      const latest = await fetchOrderById(baseUrl, headers, orderId);
      const latestStatus = extractOrderStatus(latest);
      if (
        statusUpdateSucceeded(targetStatusId, latestStatus.id, latestStatus.name, targetStatusName)
      ) {
        return {
          ok: true,
          detail: `${attempt.method} ${attempt.path}`,
          finalStatusName: latestStatus.name || targetStatusName,
        };
      }

      errors.push(
        `${attempt.method} ${attempt.path} OK pero estado final=${latestStatus.name || 'N/A'} (id=${String(latestStatus.id ?? 'N/A')}); esperado=${targetStatusName} (${targetStatusId})`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${attempt.method} ${attempt.path} -> ${msg || 'network error'}`);
    }
  }

  return { ok: false, detail: errors.join(' | ') || 'No se pudo actualizar estado' };
}

type UpdateStatusBody = {
  orderIds?: number[];
  /** IMEI ya consultado: evita race si el estado acaba de cambiar en UI */
  statusHints?: Record<string, string>;
  doa?: boolean;
  /** Despacho desde BODEGA PRODUCTO DEFECTUOSO - DTI */
  dtiDispatch?: boolean;
  /** Despacho desde BAD WAREOUSE B+D */
  bdDispatch?: boolean;
  /** Despacho desde ALMACENADO LIFE-ONE */
  lifeOneDispatch?: boolean;
  /** Si true, no reintenta órdenes que ya están en estado destino de cierre */
  skipIfAlreadyClosed?: boolean;
};

/**
 * POST /api/despacho/update-status
 * Body: { orderIds: number[], doa?: boolean, statusHints?: { [orderId]: statusName } }
 */
export async function POST(request: NextRequest) {
  const apiKey = process.env.ORDERRY_API_KEY;
  const baseUrl = process.env.ORDERRY_API_URL || 'https://api.orderry.com';

  if (!apiKey) {
    return NextResponse.json({ error: 'API key no configurada' }, { status: 500 });
  }

  let body: UpdateStatusBody;
  try {
    body = (await request.json()) as UpdateStatusBody;
  } catch {
    return NextResponse.json({ error: 'Body JSON inválido' }, { status: 400 });
  }

  const orderIds = body?.orderIds;
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return NextResponse.json({ error: 'Se requiere orderIds (array)' }, { status: 400 });
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };

  const statusCatalog = await loadStatusCatalog(baseUrl, headers);
  const hints = body.statusHints ?? {};
  const lifeOneDispatch = Boolean(body.lifeOneDispatch);
  const bdDispatch = Boolean(body.bdDispatch) && !lifeOneDispatch;
  const dtiDispatch = Boolean(body.dtiDispatch) && !bdDispatch && !lifeOneDispatch;
  const doa = Boolean(body.doa) && !dtiDispatch && !bdDispatch && !lifeOneDispatch;

  const updated: number[] = [];
  const skipped: Array<{ id: number; reason: string }> = [];
  const failed: Array<{ id: number; error: string; from?: string; to?: string; ruleId?: string }> = [];
  const usedStatuses = new Set<string>();
  const transitions: Array<{
    id: number;
    from: string;
    to: string;
    ruleId: string;
    finalStatus?: string;
  }> = [];
  const snapshotPatches: Array<{ orderId: number; statusId: number; statusName: string }> = [];

  await Promise.allSettled(
    orderIds.map(async (id) => {
      const currentOrder = await fetchOrderById(baseUrl, headers, id);
      const currentStatus = extractOrderStatus(currentOrder);
      const hintName = hints[String(id)] ?? hints[id];
      const fromName = String(hintName || currentStatus.name || '').trim();
      if (!fromName) {
        failed.push({ id, error: 'No se pudo leer el estado actual de la orden', from: '', to: '' });
        return;
      }

      const targetStatus = pickDispatchTargetStatus(statusCatalog, fromName, {
        doa,
        dtiDispatch,
        bdDispatch,
        lifeOneDispatch,
      });
      usedStatuses.add(targetStatus.name);

      if (body.skipIfAlreadyClosed && currentStatus.id === targetStatus.id) {
        skipped.push({ id, reason: `Ya en ${targetStatus.name}` });
        updated.push(id);
        transitions.push({
          id,
          from: fromName,
          to: targetStatus.name,
          ruleId: 'already_closed',
          finalStatus: currentStatus.name,
        });
        return;
      }

      const result = await applyOrderStatusChange(
        baseUrl,
        headers,
        id,
        targetStatus.id,
        targetStatus.name,
      );
      if (result.ok) {
        updated.push(id);
        const finalName = result.finalStatusName || targetStatus.name;
        transitions.push({
          id,
          from: fromName,
          to: targetStatus.name,
          ruleId: targetStatus.ruleId,
          finalStatus: finalName,
        });
        snapshotPatches.push({
          orderId: id,
          statusId: targetStatus.id,
          statusName: finalName,
        });
      } else {
        failed.push({
          id,
          error: result.detail,
          from: fromName,
          to: targetStatus.name,
          ruleId: targetStatus.ruleId,
        });
      }
    }),
  );

  await patchOrderryOrdersStatusesAfterDispatch(snapshotPatches);

  let snapshotUpserted = 0;
  if (updated.length > 0) {
    try {
      snapshotUpserted = await upsertOrderryOrdersFromOrderryApi(updated);
    } catch {
      snapshotUpserted = 0;
    }
  }

  const usedStatusList = [...usedStatuses];
  const statusUsed =
    usedStatusList.length <= 1
      ? usedStatusList[0] || 'ENTREGADO'
      : `MIXTO (${usedStatusList.join(' / ')})`;

  return NextResponse.json({
    updated,
    skipped,
    failed,
    statusUsed,
    statusCatalogSize: statusCatalog.length,
    usedStatuses: usedStatusList,
    transitions,
    snapshotUpserted,
  });
}