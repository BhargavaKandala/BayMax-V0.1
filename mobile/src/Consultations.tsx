import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { MessagesSquare, Send, Trash2 } from 'lucide-react-native';
import { useApp } from './state';
import { api } from './services/apiClient';
import { listMedications, type MedInput } from './db/repository';
import { Registration, stamp, type DoctorIdentity } from './Vitals';
import { C } from './theme/tokens';
import { Button, Card, Chip, Field, Label, Notice, Sheet } from './ui';

type Medicine = { name: string; dosage: string; proposed: boolean };
type Entry = {
  id: string;
  name: string;
  question: string;
  medicines: Medicine[];
  created_at: string;
  expires_at: string;
  reply: string | null;
  answered_at: string | null;
};

function useDescription() {
  const { t } = useApp();
  return (m: Medicine) =>
    [m.proposed ? t('consultProposed') : null, m.name, m.dosage].filter(Boolean).join(' · ');
}

function Snapshot({ items }: { items: Medicine[] }) {
  const { t } = useApp();
  const describe = useDescription();
  if (!items.length)
    return (
      <Label size={16} color={C.muted}>
        {t('consultNoMeds')}
      </Label>
    );
  return (
    <View style={{ gap: 7 }}>
      {items.map((m, i) => (
        <Label size={17} key={i}>
          {describe(m)}
        </Label>
      ))}
    </View>
  );
}

function Ask({ draft, close, sent }: { draft?: MedInput; close: () => void; sent: () => void }) {
  const { t, user } = useApp();
  const describe = useDescription();
  // Freeze the choices on open. A background schedule edit must not change reviewed text.
  const [choices] = useState<Medicine[]>(() => [
    ...(draft ? [{ name: draft.name, dosage: draft.dosage, proposed: true }] : []),
    ...listMedications(user!.id)
      .filter((m) => m.id !== draft?.id)
      .map(({ name, dosage }) => ({ name, dosage, proposed: false })),
  ]);
  const [selected, choose] = useState<Medicine[]>([]);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [identity, identify] = useState<DoctorIdentity | null>(null);
  const [question, write] = useState('');
  const [review, preview] = useState(false);
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  async function submit() {
    if (busy) return;
    wait(true);
    fail(false);
    const recipient = { phone: '+91' + phone.trim(), code: code.trim() };
    try {
      if (!identity) identify(await api<DoctorIdentity>('/doctor/preview', recipient));
      else if (review) {
        await api('/consultations', {
          ...recipient,
          credential_id: identity.id,
          approve: true,
          question: question.trim(),
          medicines: selected,
        });
        sent();
      }
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  function back() {
    fail(false);
    if (review) preview(false);
    else if (identity) identify(null);
    else close();
  }
  return (
    <Sheet
      key={review ? 'review' : identity ? 'write' : 'pair'}
      title={t(review ? 'reviewShare' : 'consultAsk')}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <Label size={17} color={C.brown}>
        {t('consultHint')}
      </Label>
      {!identity ? (
        <>
          <Label>{t('consultCode')}</Label>
          <Field
            label={t('phone') + '  (+91)'}
            maxLength={10}
            keyboardType="number-pad"
            value={phone}
            onChangeText={setPhone}
            editable={!busy}
          />
          <Field
            label={t('pairCode')}
            maxLength={8}
            keyboardType="number-pad"
            value={code}
            onChangeText={setCode}
            editable={!busy}
          />
        </>
      ) : (
        <>
          <Card tint={C.soft}>
            <Registration doctor={identity} />
          </Card>
          {review ? (
            <>
              <Label bold>{user?.full_name}</Label>
              <Label>{question.trim()}</Label>
              <Snapshot items={selected} />
              <Label size={17}>{t('consultScope')}</Label>
              <Label size={17}>{t('accessFor', { duration: t('daysWindow', { n: 7 }) })}</Label>
            </>
          ) : (
            <>
              <Field
                multiline
                maxLength={800}
                label={t('consultQuestion')}
                value={question}
                onChangeText={write}
              />
              {!!choices.length && <Label>{t('consultSelect')}</Label>}
              {choices.map((m, i) => (
                <Chip
                  key={i}
                  title={describe(m)}
                  selected={selected.includes(m)}
                  onPress={() =>
                    choose((old) => (old.includes(m) ? old.filter((x) => x !== m) : [...old, m]))
                  }
                />
              ))}
            </>
          )}
        </>
      )}
      {failed && <Notice text={t(identity ? 'consultError' : 'codeError')} />}
      {review ? (
        <Button title={t('consultSend')} loading={busy} icon={Send} onPress={submit} />
      ) : identity ? (
        <Button
          title={t('reviewShare')}
          disabled={!question.trim() || selected.length > 50}
          onPress={() => preview(true)}
        />
      ) : (
        <Button
          title={t('continue')}
          disabled={!/^[6-9]\d{9}$/.test(phone) || !/^\d{8}$/.test(code)}
          loading={busy}
          onPress={submit}
        />
      )}
      <Button title={t('back')} kind="outline" disabled={busy} onPress={back} />
    </Sheet>
  );
}

function Exchange({ item, doctor, reload }: { item: Entry; doctor: boolean; reload: () => void }) {
  const { t } = useApp();
  const [reply, write] = useState('');
  const [confirm, review] = useState(false);
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const expired = Date.parse(item.expires_at) <= Date.now();
  async function submit() {
    if (busy) return;
    wait(true);
    fail(false);
    try {
      if (doctor) await api('/doctor/consultations/' + item.id + '/reply', { reply: reply.trim() });
      else await api('/consultations/' + item.id, undefined, 'DELETE');
      reload();
    } catch {
      fail(true);
      review(false);
    } finally {
      wait(false);
    }
  }
  return (
    <Card>
      <View style={{ gap: 5 }}>
        <Label bold color={C.teal}>
          {item.name}
        </Label>
        <Label color={C.muted} size={16}>
          {stamp(item.created_at)}
        </Label>
      </View>
      <Label bold>{item.question}</Label>
      <Snapshot items={item.medicines} />
      <Label size={16} color={C.muted}>
        {t('expires')} · {stamp(item.expires_at)}
      </Label>
      {item.answered_at ? (
        <View style={{ gap: 8, backgroundColor: C.soft, padding: 14, borderRadius: 14 }}>
          <Label bold color={C.teal}>
            {t('consultReply')}
          </Label>
          <Label>{item.reply}</Label>
          <Label size={16} color={C.muted}>
            {stamp(item.answered_at)}
          </Label>
        </View>
      ) : expired ? (
        <Label>{t('consultEnded')}</Label>
      ) : doctor ? (
        <>
          {confirm ? (
            <Label>{reply.trim()}</Label>
          ) : (
            <Field
              label={t('consultReply')}
              value={reply}
              onChangeText={write}
              multiline
              maxLength={1600}
            />
          )}
          {confirm ? (
            <Button title={t('consultRespond')} loading={busy} onPress={submit} icon={Send} />
          ) : (
            <Button title={t('consultCheck')} disabled={!reply.trim()} onPress={() => review(true)} />
          )}
        </>
      ) : (
        <Label color={C.brown} bold>
          {t('consultPending')}
        </Label>
      )}
      {!doctor &&
        (confirm ? (
          <>
            <Label>{t('consultRemoveHint')}</Label>
            <Button title={t('remove')} kind="danger" loading={busy} onPress={submit} />
          </>
        ) : (
          <Button title={t('consultRemove')} icon={Trash2} kind="outline" onPress={() => review(true)} />
        ))}
      {confirm && (!doctor || !item.answered_at) && (
        <Button title={t('cancel')} disabled={busy} kind="plain" onPress={() => review(false)} />
      )}
      {failed && <Notice text={t('error')} />}
    </Card>
  );
}

function Inbox({ doctor, ask, close }: { doctor: boolean; ask: () => void; close: () => void }) {
  const { t } = useApp();
  const [items, set] = useState<Entry[] | null>(null);
  const [error, fail] = useState(false);
  const [version, bump] = useState(0);
  const reload = () => {
    set(null);
    bump((n) => n + 1);
  };
  useEffect(() => {
    let live = true,
      latest = 0;
    async function load() {
      const id = ++latest;
      if (AppState.currentState !== 'active') {
        set(null);
        return;
      }
      try {
        const result = await api<{ items: Entry[] }>(
          doctor ? '/doctor/consultations' : '/consultations',
        );
        if (live && id === latest) {
          set(result.items);
          fail(false);
        }
      } catch {
        if (live && id === latest) {
          set(null);
          fail(true);
        }
      }
    }
    void load();
    const timer = setInterval(load, 15000);
    const listener = AppState.addEventListener('change', load);
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [version, doctor]);
  return (
    <Sheet title={t('consultTitle')} onClose={close}>
      <Label color={C.brown} size={17}>
        {t('consultHint')}
      </Label>
      {!doctor && <Button title={t('consultAsk')} icon={MessagesSquare} onPress={ask} />}
      {items ? (
        items.length ? (
          items.map((item) => <Exchange key={item.id} item={item} doctor={doctor} reload={reload} />)
        ) : (
          <Label color={C.muted}>{t('consultNone')}</Label>
        )
      ) : error ? (
        <Notice text={t('error')} />
      ) : (
        <Label>{t('loading')}</Label>
      )}
      <Button title={t('refresh')} kind="outline" onPress={reload} />
      <Button title={t('done')} kind="plain" onPress={close} />
    </Sheet>
  );
}

export function ConsultationSheet({
  draft,
  doctor = false,
  close,
}: {
  draft?: MedInput;
  doctor?: boolean;
  close: () => void;
}) {
  const [compose, show] = useState(!!draft);
  return compose ? (
    <Ask draft={draft} close={draft ? close : () => show(false)} sent={() => show(false)} />
  ) : (
    <Inbox doctor={doctor} close={close} ask={() => show(true)} />
  );
}

export function ConsultationButton({
  doctor = false,
  pending = 0,
}: {
  doctor?: boolean;
  pending?: number;
}) {
  const { t } = useApp();
  const [open, show] = useState(false);
  return (
    <>
      <Button
        title={pending ? t('consultWaiting', { n: pending }) : t('consultTitle')}
        kind={pending ? 'primary' : 'outline'}
        icon={MessagesSquare}
        onPress={() => show(true)}
      />
      {open && <ConsultationSheet doctor={doctor} close={() => show(false)} />}
    </>
  );
}
