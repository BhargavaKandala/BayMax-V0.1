import { NativeModules, Platform } from 'react-native';
import { get, request } from './apiClient';

export async function downloadReport(share: string, days: 7 | 30) {
  const filename = 'BayMax-report-' + days + 'd.pdf';
  return saveCopy('/doctor/shares/' + encodeURIComponent(share) + '/report.pdf?days=' + days, filename);
}

export function downloadConsultation(id: string, doctor: boolean) {
  return saveCopy(
    (doctor ? '/doctor' : '') + '/appointments/' + encodeURIComponent(id) + '/consultation.pdf',
    'BayMax-consultation.pdf',
  );
}

async function saveCopy(path: string, filename: string) {
  const token = get('token');
  const res = await request(path);
  if (res.headers.get('content-type')?.split(';')[0] !== 'application/pdf') throw Error('report');
  const blob = await res.blob();
  if (!token || token !== get('token') || !blob.size) throw Error('session');
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const pdf = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reader.onabort = () => reject(Error('report'));
    reader.readAsDataURL(blob);
  });
  if (token !== get('token')) throw Error('session');
  await NativeModules.ReportExport.save(filename, pdf);
}
