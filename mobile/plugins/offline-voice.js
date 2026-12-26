// Expo Speech's Android binding normally offers network voices and omits volume.
// Apply a small, version-checked native adaptation before Android compilation.
const fs = require('fs');
const path = require('path');
const dir = path.join(
  __dirname,
  '../node_modules/expo-speech/android/src/main/java/expo/modules/speech',
);
function adapt(file, edits) {
  const name = path.join(dir, file);
  let code = fs.readFileSync(name, 'utf8').replace(/\r\n/g, '\n');
  for (const [old, next] of edits) {
    if (code.includes(next)) continue;
    if (!code.includes(old))
      throw Error('Check Expo Speech offline binding after dependency upgrade: ' + file);
    code = code.replace(old, next);
  }
  fs.writeFileSync(name, code);
}
adapt('SpeechOptions.kt', [
  ['@Field val voice: String?', '@Field val volume: Float? = null,\n  @Field val voice: String?'],
]);
adapt('SpeechModule.kt', [
  ['textToSpeech.voices.toList()', 'textToSpeech.voices.filterNot { it.isNetworkConnectionRequired }'],
  ['val locale = Locale(it)', 'val locale = Locale.forLanguageTag(it)'],
  [
    '    textToSpeech.speak(\n      text,\n      TextToSpeech.QUEUE_ADD,\n      null,',
    `    val selectedVoice = textToSpeech.voice
    if (selectedVoice == null || selectedVoice.isNetworkConnectionRequired || selectedVoice.name != options.voice) {
      sendEvent(speakingErrorEvent, idToMap(id))
      return
    }
    textToSpeech.speak(
      text,
      TextToSpeech.QUEUE_ADD,
      Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, options.volume ?: 1f) },`,
  ],
]);
