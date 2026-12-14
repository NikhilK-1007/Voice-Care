const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasNonLatinScript,
  detectBlockLanguages,
  detectRomanizedLanguage,
  splitIntoBlocks
} = require('../services/multilingual');

test('detects the script of each language block', () => {
  assert.deepEqual(detectBlockLanguages('ನನಗೆ ಮೂರು ದಿನಗಳಿಂದ ಜ್ವರ ಇದೆ'), ['kn']);
  assert.deepEqual(detectBlockLanguages('எனக்கு மூன்று நாட்களாக காய்ச்சல்'), ['ta']);
  assert.deepEqual(detectBlockLanguages('मुझे तीन दिन से बुखार है'), ['hi']);
  assert.deepEqual(detectBlockLanguages('fever for three days'), []);
  assert.equal(hasNonLatinScript('fever 3 days'), false);
  assert.equal(hasNonLatinScript('ಜ್ವರ 3 days'), true);
});

test('romanized Kanglish and Tanglish blocks are recognised', () => {
  assert.equal(detectRomanizedLanguage('nange mooru dina jwara ide'), 'kn');
  assert.equal(detectRomanizedLanguage('enakku moonu naal kaichal irukku'), 'ta');
  assert.equal(detectRomanizedLanguage('I take Metformin daily'), '');
  assert.equal(detectRomanizedLanguage('my pet tale is funny'), '');
});

test('a Tamil sentence followed by a Kannada sentence becomes two blocks', () => {
  const text =
    'எனக்கு மூன்று நாட்களாக காய்ச்சல் இருக்கிறது. ನನಗೆ ತಲೆನೋವು ಇದೆ. I take Metformin 500mg.';
  const blocks = splitIntoBlocks(text);
  assert.equal(blocks.length, 3);
  assert.deepEqual(detectBlockLanguages(blocks[0]), ['ta']);
  assert.deepEqual(detectBlockLanguages(blocks[1]), ['kn']);
  assert.deepEqual(detectBlockLanguages(blocks[2]), []);
});

test('splitting never drops the patient words', () => {
  const text = 'ನನಗೆ ಜ್ವರ ಇದೆ, ಮತ್ತು ತಲೆನೋವು ಇದೆ. Cough is worse at night!';
  const joined = splitIntoBlocks(text).join(' ');
  for (const word of ['ಜ್ವರ', 'ತಲೆನೋವು', 'Cough', 'night']) {
    assert.ok(joined.includes(word), `missing ${word}`);
  }
});

test('a decimal number is not split into two blocks', () => {
  const blocks = splitIntoBlocks('Temperature is 101.5 today.');
  assert.equal(blocks.length, 1);
});

test('an empty or whitespace description returns no blocks', () => {
  assert.deepEqual(splitIntoBlocks(''), []);
  assert.deepEqual(splitIntoBlocks('   \n  '), []);
});

test('a long block is split below the per-block limit', () => {
  const text = `${'ಜ್ವರ ಮತ್ತು ತಲೆನೋವು, '.repeat(30)}ಇದೆ.`;
  const blocks = splitIntoBlocks(text);
  assert.ok(blocks.length > 1);
  for (const block of blocks) {
    assert.ok(block.length <= 240, `block too long: ${block.length}`);
  }
  assert.ok(blocks.join(' ').includes('ಜ್ವರ'));
});
