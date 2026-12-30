import { NativeModules, Platform } from 'react-native';
import { get, request } from './apiClient';

export async function downloadReport(share: string, days: 7 | 30) {
  const token = get('token');
  const filename = 'BayMax-report-' + days + 'd.pdf';
  const res = await request('/doctor/shares/' + encodeURIComponent(share) + '/report.pdf?days=' + days);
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
