import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Activity, Droplet, HeartPulse } from 'lucide-react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { useApp } from './state';
import { Button, Card, Chip, Label, Row } from './ui';
import { C } from './theme/tokens';
import { Kind, kinds, Readings, stamp, units } from './Vitals';
import { Report, shortDate, summarize } from './doctorStats';
import { downloadReport } from './services/report';

const icons = { BP: Activity, GLUCOSE: Droplet, PULSE: HeartPulse };
function display(r: { value: number; diastolic: number | null }) {
  return r.diastolic === null ? String(r.value) : r.value + '/' + r.diastolic;
}

function Trend({ stats }: { stats: ReturnType<typeof summarize> }) {
  const { t } = useApp();
  const [width, resize] = useState(300);
  const { daily, start, end } = stats;
  const bp = daily[0].diastolic !== null;
  const values = daily.flatMap((d) => (d.diastolic === null ? [d.value] : [d.value, d.diastolic]));
  const lo = Math.floor(Math.min(...values)) - 1;
  const hi = Math.ceil(Math.max(...values)) + 1;
  const x = (day: number) => 42 + ((width - 54) * (day - start)) / (end - start);
  const y = (n: number) => 120 - (106 * (n - lo)) / (hi - lo);
  const mid = Math.floor((start + end) / 2);
  return (
    <View
      style={{ gap: 8 }}
      onLayout={(event) => resize(Math.max(260, Math.floor(event.nativeEvent.layout.width)))}
    >
      <Row wrap>
        <Label bold size={15}>
          {t('dailyMean')}
        </Label>
        {bp && (
          <>
            <Label color={C.teal} size={14}>
              ● {t('upper')}
            </Label>
            <Label color={C.red} size={14}>
              ● {t('lower')}
            </Label>
          </>
        )}
      </Row>
      <Svg width="100%" height={168} viewBox={'0 0 ' + width + ' 150'}>
        {[lo, (hi + lo) / 2, hi].map((n) => (
          <Line
            key={n}
            x1={38}
            x2={width - 6}
            y1={y(n)}
            y2={y(n)}
            stroke={C.line}
            strokeDasharray="4 3"
          />
        ))}
        {[lo, hi].map((n) => (
          <SvgText key={n} x={34} y={y(n) + 4} fill={C.muted} fontSize={12} textAnchor="end">
            {n}
          </SvgText>
        ))}
        {[start, mid, end].map((d, i) => (
          <SvgText
            key={d}
            x={x(d)}
            y={144}
            textAnchor={i === 0 ? 'start' : i === 1 ? 'middle' : 'end'}
            fill={C.muted}
            fontSize={12}
          >
            {shortDate(d)}
          </SvgText>
        ))}
        {(['value', 'diastolic'] as const).map((key) => {
          if (!bp && key === 'diastolic') return null;
          const color = key === 'value' ? C.teal : C.red;
          return daily.flatMap((d, i) => {
            const prev = daily[i - 1];
            return [
              prev?.date === d.date - 1 && (
                <Line
                  key={key + 'line' + i}
                  x1={x(prev.date)}
                  y1={y(prev[key]!)}
                  x2={x(d.date)}
                  y2={y(d[key]!)}
                  stroke={color}
                  strokeWidth={2.5}
                />
              ),
              <Circle key={key + i} cx={x(d.date)} cy={y(d[key]!)} r={3.5} fill={color} />,
            ];
          });
        })}
      </Svg>
    </View>
  );
}

export function DoctorDashboard({ report, shareId }: { report: Report; shareId: string }) {
  const { t } = useApp();
  const available = report.vital_kinds ?? kinds;
  const [kind, pick] = useState<Kind>(available[0]);
  const [period, choose] = useState<7 | 30>(7);
  const [details, expand] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const stats = summarize(report, kind, period);
  const { average, rows, daily, doses, medicines } = stats;
  return (
    <>
      <Label size={15} color={C.muted}>
        {t('expires')} · {stamp(report.expires_at)}
      </Label>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Label heavy size={20}>
          {t('analytics')}
        </Label>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([7, 30] as const).map((n) => (
            <Chip
              key={n}
              title={t('daysWindow', { n })}
              selected={period === n}
              onPress={() => {
                choose(n);
                expand(false);
              }}
            />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {available.map((k) => {
          const latest = stats.items.find((r) => r.kind === k);
          const on = kind === k,
            color = on ? C.white : C.navy;
          const Icon = icons[k];
          return (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => pick(k)}
              style={{
                flex: 1,
                minWidth: 98,
                borderRadius: 17,
                padding: 11,
                gap: 6,
                backgroundColor: on ? C.teal : C.white,
                borderWidth: 1,
                borderColor: on ? C.teal : C.line,
              }}
            >
              <Icon color={on ? C.mint : C.teal} size={21} />
              <Label bold color={color} size={14}>
                {t(k)}
              </Label>
              <View style={{ flex: 1 }} />
              <Label heavy color={color} size={19}>
                {latest ? display(latest) : '—'}
              </Label>
              <Label color={color} size={13}>
                {units[k]}
              </Label>
            </Pressable>
          );
        })}
      </View>
      {average && (
        <Card>
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}
          >
            <View>
              <Label size={14} color={C.muted}>
                {t('mean')}
              </Label>
              <Label size={17} heavy color={C.teal}>
                {display(average)} {units[kind]}
              </Label>
            </View>
            <View>
              <Label size={14} color={C.muted}>
                {t('readings')}
              </Label>
              <Label size={17} heavy>
                {rows.length}
              </Label>
            </View>
            <View>
              <Label size={14} color={C.muted}>
                {t('daysLogged')}
              </Label>
              <Label size={17} heavy>
                {daily.length}/{period}
              </Label>
            </View>
          </View>
          <Trend stats={stats} />
          <Label size={14} color={C.muted}>
            {t('latest')} · {stamp(rows[0].measured_at)}
          </Label>
        </Card>
      )}
      {doses && (
        <Card tint={C.soft}>
          <Label bold>
            {t('doseRecords')} · {doses.length}
          </Label>
          {Array.from(medicines, ([name, count]) => (
            <Label key={name}>
              {name} × {count}
            </Label>
          ))}
          {!!doses.length && (
            <Button
              kind="outline"
              title={t(details ? 'hideDetails' : 'showMore')}
              onPress={() => expand(!details)}
            />
          )}
          {details &&
            doses.map((dose, i) => (
              <Label size={15} key={i}>
                {dose.name} · {stamp(dose.taken_at)}
              </Label>
            ))}
        </Card>
      )}
      {report.allow_pdf ? (
        <Card>
          <Label bold>
            {t('daysWindow', { n: period })} · {t(doses ? 'withDoses' : 'vitalsOnly')}
          </Label>
          <Label size={15}>{t('pdfPrivacy')}</Label>
          <Button
            title={t('downloadPdf')}
            loading={saving}
            onPress={async () => {
              setFailed(false);
              setSaving(true);
              try {
                await downloadReport(shareId, period);
              } catch {
                setFailed(true);
              } finally {
                setSaving(false);
              }
            }}
          />
          {failed && <Label color={C.red}>{t('error')}</Label>}
        </Card>
      ) : (
        <Label color={C.muted}>{t('viewOnly')}</Label>
      )}
      <Readings key={kind + period} items={rows} kind={kind} />
    </>
  );
}
