/** Check access on each tap. Never persist a callback number or infer a call outcome. */
export async function openCallback(
  contact: () => Promise<{ phone_number: string }>,
  active: () => boolean,
  open: (uri: string) => Promise<unknown>,
) {
  const person = await contact();
  if (!active()) return;
  if (!/^\+91[6-9][0-9]{9}$/.test(person.phone_number)) throw new Error('Invalid callback number');
  await open('tel:' + person.phone_number);
}
