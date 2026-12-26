import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { CheckSquare, RefreshCw, Square, UserMinus, UsersRound } from 'lucide-react-native';
import { api, stored, type User } from '@/services/apiClient';
import { useApp } from '@/state';
import { C } from '@/theme/tokens';
import { Button, Card, Label, Notice, Row, Sheet } from '@/ui';

type Member = {
  link_id: string;
  full_name: string;
  relationship: string;
  can_edit_schedule: boolean;
};

export function ManageCircle() {
  const { user } = useApp();
  if (user?.role !== 'ELDER') return null;
  return <AccessList key={user.id} elderId={user.id} />;
}

function AccessList({ elderId }: { elderId: string }) {
  const { t, online, saveUser } = useApp();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'error' | 'saved' | 'accessRemoved' | null>(null);
  const inFlight = useRef(false);

  async function request(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch {
      setMessage('error');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function refresh() {
    void request(async () => {
      const data = await api<{ caretakers: Member[] }>('/care-links/caretakers');
      setMembers(data.caretakers);
    });
  }

  useEffect(() => {
    if (online) refresh();
    else setRemoving(null);
  }, [online]);

  function toggle(member: Member) {
    void request(async () => {
      const { can_edit_schedule } = await api<Pick<Member, 'can_edit_schedule'>>(
        '/care-links/' + member.link_id + '/permissions',
        { can_edit_schedule: !member.can_edit_schedule },
        'PATCH',
      );
      setMembers(
        (current) =>
          current?.map((item) =>
            item.link_id === member.link_id ? { ...item, can_edit_schedule } : item,
          ) ?? null,
      );
      setMessage('saved');
    });
  }

  function remove(member: Member) {
    void request(async () => {
      setRemoving(null);
      const { user } = await api<{ user: User }>('/care-links/' + member.link_id, undefined, 'DELETE');
      // Do not restore a session if the elder signed out while the request was pending.
      if (user.id !== elderId || stored<User | null>('user', null)?.id !== elderId) return;
      saveUser(user);
      setMembers((current) => current?.filter((item) => item.link_id !== member.link_id) ?? null);
      setMessage('accessRemoved');
    });
  }

  return (
    <Card>
      <Row>
        <UsersRound color={C.teal} />
        <Label size={24} bold>
          {t('familyAccess')}
        </Label>
      </Row>
      {!online ? (
        <Label color={C.muted}>{t('onlineRequired')}</Label>
      ) : (
        <>
          {members?.length === 0 && <Label color={C.muted}>{t('noFamily')}</Label>}
          {members?.map((member) => {
            const Icon = member.can_edit_schedule ? CheckSquare : Square;
            return (
              <View
                key={member.link_id}
                style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 16, gap: 16 }}
              >
                <Label bold>
                  {member.full_name} · {member.relationship}
                </Label>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: member.can_edit_schedule, disabled: busy }}
                  accessibilityLabel={member.full_name + ', ' + t('allowEdits')}
                  disabled={busy}
                  onPress={() => toggle(member)}
                  style={{
                    minHeight: 64,
                    padding: 16,
                    borderRadius: 16,
                    justifyContent: 'center',
                    backgroundColor: member.can_edit_schedule ? C.mint : C.bg,
                  }}
                >
                  <Row>
                    <Icon color={C.teal} size={28} />
                    <Label color={C.teal} bold>
                      {t('allowEdits')}
                    </Label>
                  </Row>
                </Pressable>
                <Button
                  title={t('removeAccess')}
                  kind="danger"
                  icon={UserMinus}
                  disabled={busy}
                  onPress={() => setRemoving(member)}
                />
              </View>
            );
          })}
          {message && <Notice good={message !== 'error'} text={t(message)} />}
          <Button
            title={t(message === 'error' ? 'retry' : 'refresh')}
            kind="outline"
            icon={RefreshCw}
            loading={busy}
            onPress={refresh}
          />
          {removing && (
            <Sheet title={t('removeAccess')} onClose={() => setRemoving(null)}>
              <Label>{t('confirmRemove', { name: removing.full_name })}</Label>
              <Button
                title={t('removeAccess')}
                kind="danger"
                icon={UserMinus}
                disabled={busy}
                onPress={() => remove(removing)}
              />
              <Button title={t('cancel')} kind="outline" onPress={() => setRemoving(null)} />
            </Sheet>
          )}
        </>
      )}
    </Card>
  );
}
