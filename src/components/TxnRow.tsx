import React from 'react';
import { formatINR } from '../lib/money';
import { useStore } from '../state/AppStore';
import { C, categoryColor, categoryIcon } from '../theme';
import { COMPANY_ID, type Transaction } from '../types';
import { Badge, ListItem } from './ui';

export function TxnRow({ t, onPress }: { t: Transaction; onPress?: () => void }) {
  const { nameOf } = useStore();
  const isSettle = t.entryType === 'SETTLEMENT';
  const to = t.shares[0]?.memberId ?? '';
  const title = isSettle
    ? `${nameOf(t.paidById)} → ${nameOf(to)}`
    : t.description || t.category;
  const sub = isSettle
    ? `${t.time} · ${t.description}`
    : `${t.time} · ${nameOf(t.paidById)} paid${t.bankDetails ? ` (${t.bankDetails})` : ''}` +
      (t.shares.length ? ` · split ${t.shares.length} way${t.shares.length > 1 ? 's' : ''}` : '');
  const sponsored = !isSettle && t.sponsoredPaise > 0;

  return (
    <ListItem
      icon={categoryIcon(t.category)}
      iconColor={categoryColor(t.category)}
      title={title}
      subtitle={sub}
      right={formatINR(t.totalPaise)}
      rightColor={t.status === 'VOID' ? C.faint : C.ink}
      rightSub={sponsored ? `${formatINR(t.sponsoredPaise)} sponsored` : undefined}
      onPress={onPress}
      badges={
        <>
          {isSettle ? (
            <Badge kind="settlement" text={t.paidById === COMPANY_ID ? 'REIMBURSED' : to === COMPANY_ID ? 'REPAID CO.' : 'SETTLED'} />
          ) : (
            <Badge kind={t.accountType === 'COMPANY' ? 'company' : 'personal'} />
          )}
          {sponsored ? <Badge kind="sponsor" /> : null}
          {t.receipt ? <Badge kind="bill" /> : null}
          {t.status === 'VOID' ? <Badge kind="void" /> : null}
          {t.syncError ? <Badge kind="void" text="NOT ACCEPTED" /> : null}
          <Badge kind={t.syncStatus === 'PENDING' ? 'pending' : 'synced'} />
        </>
      }
    />
  );
}
