import { useState } from 'react';
import { View } from 'react-native';
import { Clock3, ClipboardCheck, FilePenLine } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Chip, Field, Label, Notice, Row } from './ui';
import { api, RequestError } from './services/apiClient';
import { DoctorIdentity, stamp } from './Vitals';
import { C } from './theme/tokens';

type Provider = 'DOCTRACE' | 'EXPORT' | null;
export const correctionLabels = {
  full_name: 'name',
  council: 'council',
  registration: 'regNumber',
} as const;
export type Correction = keyof typeof correctionLabels;
type Submitted = Omit<DoctorIdentity, 'expires_at'> & {
  correction_field?: Correction | null;
  submitted_at: string;
  registry: Provider;
  registry_result: string | null;
  registry_checked: string | null;
  registry_until: string | null;
};

export type Review = { provider: Provider } & (
  | (Submitted & DoctorIdentity & { status: 'VERIFIED' })
  | (Submitted & { status: 'PENDING' | 'ON_HOLD' })
  | { status: 'NEW' | 'EXPIRED' | 'REVOKED' | 'REJECTED' | 'WITHDRAWN' }
);

export function CheckTimes({ review }: { review: Submitted }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 6 }}>
      <Label size={16} color={C.muted}>
        {t('submittedOn')} · {stamp(review.submitted_at)}
      </Label>
      <Label size={16} bold>
        {review.registry === 'DOCTRACE'
          ? 'DocTrace'
          : t(review.registry === 'EXPORT' ? 'exportCheck' : 'manualReview')}
      </Label>
      {review.registry_checked && (
        <Label size={16}>
          {t('lastAttempt')} · {stamp(review.registry_checked)}
        </Label>
      )}
      {review.registry_until && review.registry_result !== 'UNAVAILABLE' && (
        <Label size={16}>
          {t('matchUntil')} · {stamp(review.registry_until)}
        </Label>
      )}
    </View>
  );
}

export function DoctorApplication({ review, refresh }: { review: Review; refresh: () => void }) {
  const { t } = useApp();
  const [mode, setMode] = useState<'status' | 'edit' | 'withdraw'>('status');
  const [error, fail] = useState<'error' | 'reviewChanged' | null>(null);
  const [busy, wait] = useState(false);
  const [consent, confirm] = useState(false);
  const pending = review.status === 'PENDING' ? review : null;
  const [name, setName] = useState(pending?.full_name || '');
  const [council, setCouncil] = useState(pending?.council || '');
  const [registration, setRegistration] = useState(pending?.registration || '');
  const live = review.provider === 'DOCTRACE';
  const field = pending?.correction_field;
  const normalize = (value: string) => value.trim().toUpperCase().replace(/\s+/g, ' ');
  const unchanged =
    field &&
    pending &&
    normalize(pending[field]) === normalize({ full_name: name, council, registration }[field]);
  const guidance = field && (
    <View style={{ backgroundColor: C.pale, borderRadius: 14, padding: 14, gap: 6 }}>
      <Label bold color={C.brown}>
        {t(correctionLabels[field])}
      </Label>
      <Label size={16} color={C.brown}>
        {t('correctionHint')}
      </Label>
    </View>
  );

  async function submit() {
    if (busy) return;
    wait(true);
    fail(null);
    try {
      if (mode === 'withdraw' && pending) {
        await api('/doctor/credential/' + pending.id, undefined, 'DELETE');
      } else {
        await api('/doctor/credential', {
          full_name: name,
          council,
          registration,
          replaces: pending?.id,
          allow_doctrace: live && consent,
        });
      }
      refresh();
    } catch (e) {
      fail(e instanceof RequestError && e.status === 409 ? 'reviewChanged' : 'error');
    } finally {
      wait(false);
    }
  }

  function cancel() {
    setMode('status');
    confirm(false);
    fail(null);
    setName(pending?.full_name || '');
    setCouncil(pending?.council || '');
    setRegistration(pending?.registration || '');
  }

  if (review.status === 'VERIFIED') return null;
  if (review.status === 'ON_HOLD' || (review.status === 'PENDING' && mode !== 'edit')) {
    return (
      <Card>
        <Row>
          {field ? <FilePenLine color={C.brown} size={24} /> : <Clock3 color={C.teal} size={24} />}
          <Label bold color={field ? C.brown : C.teal}>
            {t(
              field
                ? 'correctionNeeded'
                : review.status === 'ON_HOLD'
                  ? 'registryHold'
                  : 'reviewPending',
            )}
          </Label>
        </Row>
        <View style={{ gap: 4 }}>
          <Label bold>{review.full_name}</Label>
          <Label size={16}>
            {review.council} · {review.registration}
          </Label>
        </View>
        <CheckTimes review={review} />
        {guidance || (
          <Label>
            {t(
              review.registry_result === 'MATCH'
                ? 'identityPending'
                : review.registry_result === 'UNAVAILABLE'
                  ? 'registryUnavailable'
                  : review.registry_result === 'REVIEW'
                    ? 'registryReview'
                    : 'reviewHint',
            )}
          </Label>
        )}
        {error && <Notice text={t(error)} />}
        {pending &&
          (mode === 'withdraw' ? (
            <>
              <Label bold>{t('withdrawHint')}</Label>
              <Button title={t('confirmWithdrawal')} kind="danger" onPress={submit} loading={busy} />
              <Button title={t('cancel')} kind="outline" onPress={cancel} disabled={busy} />
            </>
          ) : (
            <>
              <Button
                title={t('editApplication')}
                kind={field ? 'primary' : 'outline'}
                onPress={() => setMode('edit')}
              />
              <Button
                title={t('withdrawApplication')}
                kind="danger"
                onPress={() => setMode('withdraw')}
              />
            </>
          ))}
      </Card>
    );
  }

  return (
    <>
      {review.status === 'WITHDRAWN' ? (
        <Card tint={C.soft}>
          <Label bold>{t('withdrawn')}</Label>
        </Card>
      ) : (
        review.status !== 'NEW' && !pending && <Notice text={t('reviewEnded')} />
      )}
      {pending && <Label bold>{t('replaceHint')}</Label>}
      {guidance}
      <Label>
        {t(live ? 'registryNotice' : review.provider === 'EXPORT' ? 'exportNotice' : 'reviewHint')}
      </Label>
      <Field label={t('name')} value={name} onChangeText={setName} maxLength={120} />
      <Field label={t('council')} value={council} onChangeText={setCouncil} maxLength={100} />
      <Field
        label={t('regNumber')}
        value={registration}
        onChangeText={setRegistration}
        autoCapitalize="characters"
        maxLength={40}
      />
      {live && <Chip title={t('allowDocTrace')} selected={consent} onPress={() => confirm(!consent)} />}
      {error && <Notice text={t(error)} />}
      <Button
        title={t(pending ? 'resubmit' : 'requestReview')}
        icon={ClipboardCheck}
        loading={busy}
        onPress={submit}
        disabled={
          !!unchanged ||
          (live && !consent) ||
          name.trim().length < 2 ||
          council.trim().length < 2 ||
          !/^[a-zA-Z0-9][a-zA-Z0-9./-]+$/.test(registration.trim())
        }
      />
      {pending && <Button title={t('cancel')} kind="outline" onPress={cancel} disabled={busy} />}
    </>
  );
}
