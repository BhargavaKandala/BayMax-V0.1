import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import {
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  MapPin,
  Phone,
  Search as SearchIcon,
  Store,
} from 'lucide-react-native';
import { useApp } from './state';
import { C } from './theme/tokens';
import { Button, Card, Chip, Field, Label, Notice, Row, Sheet } from './ui';
import { onePoint, type Point } from './services/location';
import {
  destination,
  dial,
  directory,
  findPharmacies,
  pageSize,
  pins,
  radius,
  valid,
  type Search,
  type Match,
} from './services/pharmacies';

function Credits() {
  const { t } = useApp();
  return (
    <View style={{ gap: 4 }}>
      <Label size={16} color={C.muted}>
        {t('pharmSource', { date: directory().date })}
      </Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[
          ['© OpenStreetMap contributors · ODbL', 'https://www.openstreetmap.org/copyright'],
          ['HOT / HDX · ', 'https://data.humdata.org/dataset/hotosm_ind_health_facilities'],
          ['geoBoundaries', 'https://www.geoboundaries.org/'],
        ].map(([title, url]) => (
          <Pressable
            key={url}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(url).catch(() => {})}
            style={{ paddingVertical: 6 }}
          >
            <Label size={16} color={C.teal}>
              {title}
            </Label>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Nearby({ origin, items, offset }: { origin: Point; items: Match[]; offset: number }) {
  const { t } = useApp();
  const { labels, farthest } = pins(origin, items);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ overflow: 'hidden', backgroundColor: C.soft, borderRadius: 18 }}>
        <Svg viewBox="0 0 300 190" width="100%" height={192} accessible={false}>
          <Circle cx={150} cy={95} r={74} fill={C.mint} stroke="#8FC5BA" />
          <Circle cx={150} cy={95} r={37} fill="none" stroke="#8FC5BA" strokeDasharray="4 4" />
          <Path d="M150 21V169 M76 95H224" stroke="#8FC5BA" strokeDasharray="3 5" />
          <SvgText x="25" y="25" fill={C.navy} fontWeight="bold" fontSize="14" textAnchor="middle">
            N
          </SvgText>
          <Path d="M25 31L18 49L25 45L32 49Z" fill={C.navy} />
          <SvgText x={16} y={174} fontSize={13} fill={C.muted}>
            {farthest.toFixed(1)} km
          </SvgText>
          <Circle cx={150} cy={95} r={9} fill={C.white} />
          <Circle cx={150} cy={95} r={6} fill="#215EAA" />
          {labels.map(({ px, py, x, y }, i) => (
            <G key={items[i].id}>
              <Line x1={px} y1={py} x2={x} y2={y} stroke={C.teal} strokeWidth={1.5} />
              <Circle cx={px} cy={py} r={3} fill={C.teal} />
              <Circle cx={x} cy={y} r={14} fill={C.teal} stroke={C.white} strokeWidth={2} />
              <SvgText
                x={x}
                y={y + 5}
                textAnchor="middle"
                fill={C.white}
                fontWeight="bold"
                fontSize={14}
              >
                {offset + i + 1}
              </SvgText>
            </G>
          ))}
        </Svg>
      </View>
      <Label size={16} color={C.muted}>
        {t('pharmDistance')}
      </Label>
      <Credits />
    </View>
  );
}

type Choose = (id: string) => void;
function Result({
  item,
  index,
  call,
  choose,
}: {
  item: Match;
  index: number;
  call: () => void;
  choose?: Choose;
}) {
  const { t } = useApp();
  const [error, fail] = useState(false);
  return (
    <Card>
      <Row>
        <View style={{ backgroundColor: C.teal, borderRadius: 24, minWidth: 42, padding: 8 }}>
          <Label color={C.white} bold center>
            {index}
          </Label>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Label heavy size={21}>
            {item.name || t('pharmStore')}
          </Label>
          {item.km !== undefined && (
            <Label bold color={C.teal}>
              {item.km < 1 ? Math.round(item.km * 1000) + ' m' : item.km.toFixed(1) + ' km'}
            </Label>
          )}
        </View>
      </Row>
      {!!item.area && (
        <Label size={17} color={C.muted}>
          {item.area}
        </Label>
      )}
      {item.allDay && (
        <Label bold color={C.teal}>
          {t('pharmOpen')}
        </Label>
      )}
      {choose && <Button title={t('planSelect')} onPress={() => choose(item.id)} />}
      <Button
        kind="outline"
        icon={MapPin}
        title={t('pharmMap')}
        onPress={() => void Linking.openURL(destination(item)).catch(() => fail(true))}
      />
      {item.phone ? (
        <Button icon={Phone} title={t('call')} onPress={call} />
      ) : (
        <Label color={C.muted} size={16}>
          {t('pharmNoPhone')}
        </Label>
      )}
      {error && <Notice text={t('error')} />}
    </Card>
  );
}

export function PharmacyFinder({ close, choose }: { close: () => void; choose?: Choose }) {
  const { t } = useApp();
  const [text, write] = useState('');
  const [search, find] = useState<Search | null>(null);
  const [allDay, filter] = useState(false);
  const [withPhone, phoneOnly] = useState(false);
  const [offset, page] = useState(0);
  const [contact, call] = useState<Match | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const results = useMemo(
    () => (search === null ? [] : findPharmacies(search, allDay, withPhone)),
    [search, allDay, withPhone],
  );
  const items = results.slice(offset, offset + pageSize);
  function reset(value: Search | null) {
    generation.current++;
    find(value);
    fail('');
    wait(false);
    page(0);
    filter(false);
    phoneOnly(false);
  }
  async function nearby() {
    const id = ++generation.current;
    fail('');
    wait(true);
    const denied = () => {
      if (id !== generation.current) return;
      generation.current++;
      wait(false);
      fail(t('pharmDenied'));
    };
    const timer = setTimeout(denied, 12000);
    try {
      const point = await onePoint();
      if (!valid(point)) denied();
      else if (id === generation.current) reset(point);
    } catch {
      denied();
    } finally {
      clearTimeout(timer);
    }
  }
  if (contact)
    return (
      <Sheet
        key="call"
        title={t('call')}
        onClose={() => {
          fail('');
          call(null);
        }}
      >
        <Label heavy>{contact.name || t('pharmStore')}</Label>
        {!!contact.area && <Label>{contact.area}</Label>}
        <Label heavy size={23}>
          {contact.phone}
        </Label>
        <Label>{t('pharmVerify')}</Label>
        <Notice text={error} />
        <Button
          title={t('openDialer')}
          icon={Phone}
          onPress={() => void Linking.openURL(dial(contact.phone)).catch(() => fail(t('error')))}
        />
        <Button
          kind="plain"
          title={t('cancel')}
          onPress={() => {
            fail('');
            call(null);
          }}
        />
      </Sheet>
    );
  return (
    <Sheet key={search === null ? 'start' : 'matches' + offset} title={t('pharmTitle')} onClose={close}>
      {search === null ? (
        <>
          <Label>{t('pharmPrivacy')}</Label>
          <Button title={t('pharmGPS')} icon={LocateFixed} onPress={nearby} loading={busy} />
          <Notice text={error} />
          <Field
            label={t('pharmArea')}
            value={text}
            maxLength={72}
            onChangeText={write}
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => {
              if (text.trim().length >= 2) reset(text.trim());
            }}
          />
          <Button
            icon={SearchIcon}
            title={t('pharmSearch')}
            kind="outline"
            disabled={text.trim().length < 2}
            onPress={() => reset(text.trim())}
          />
          <Label size={17} color={C.muted}>
            {t('pharmVerify')}
          </Label>
          <Credits />
        </>
      ) : (
        <>
          <Label bold>{typeof search === 'string' ? search : t('pharmWithin', { n: radius })}</Label>
          <Row wrap>
            <Chip
              title={t('pharmOpen')}
              selected={allDay}
              onPress={() => {
                filter(!allDay);
                page(0);
              }}
            />
            <Chip
              title={t('pharmHasPhone')}
              selected={withPhone}
              onPress={() => {
                phoneOnly(!withPhone);
                page(0);
              }}
            />
          </Row>
          <Button kind="outline" title={t('pharmNew')} onPress={() => reset(null)} />
          {!items.length ? (
            <Label>{t('pharmNone')}</Label>
          ) : (
            <>
              <Label bold>
                {offset + 1}–{offset + items.length} / {results.length}
              </Label>
              {typeof search !== 'string' && <Nearby origin={search} items={items} offset={offset} />}
              <Label size={16} color={C.muted}>
                {t('pharmVerify')}
              </Label>
              {items.map((item, i) => (
                <Result
                  key={item.id}
                  item={item}
                  index={offset + i + 1}
                  call={() => call(item)}
                  choose={choose}
                />
              ))}
              {offset + items.length < results.length && (
                <Button
                  title={t('pharmNext')}
                  after={ChevronRight}
                  onPress={() => page(offset + pageSize)}
                />
              )}
              {offset > 0 && (
                <Button
                  kind="outline"
                  icon={ChevronLeft}
                  title={t('pharmPrevious')}
                  onPress={() => page(offset - pageSize)}
                />
              )}
            </>
          )}
          {(typeof search === 'string' || !items.length) && <Credits />}
        </>
      )}
      <Button kind="plain" title={t('done')} onPress={close} />
    </Sheet>
  );
}

export function PharmacyButton() {
  const { t } = useApp();
  const [open, show] = useState(false);
  return (
    <>
      <Button title={t('pharmTitle')} icon={Store} kind="outline" onPress={() => show(true)} />
      {open && <PharmacyFinder close={() => show(false)} />}
    </>
  );
}
