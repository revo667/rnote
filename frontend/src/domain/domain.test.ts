import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, addMonths, dayLabel, daysBetween, momentOf, monday, wallClock, weekNumber } from './dates.ts'
import { addTag, checkLine, cleanTitle, countWords, excerptOf, findMention, fold, linkMention, matchesQuery, plain, removeTag, renameLinks, tagsOf, taskLines, taskTitle, titleKey } from './text.ts'

test('Turkish text folds without moving positions', () => {
  assert.equal(fold('IŞIK İğne'), 'isik igne')
  assert.equal(fold('İİ').length, 2)
  assert.ok(matchesQuery('Türkçe Şiir', 'turkce ş'))
})

test('tags are read, added and removed in the text', () => {
  assert.deepEqual(tagsOf('# Baş\n#iş ve #İş `#kod` [[a#b]] #42\n```\n#c\n```'), ['iş'])
  assert.equal(addTag('metin\n', 'yeni iş'), 'metin\n\n#yeni-iş\n')
  assert.equal(addTag('metin\n\n#bir', '#iki'), 'metin\n\n#bir #iki\n')
  assert.equal(addTag('metin #bir', 'Bir'), 'metin #bir')
  assert.equal(removeTag('a #bir b #birlik', 'bir'), 'a b #birlik')
})

test('links follow a rename and mentions become links', () => {
  assert.equal(renameLinks('[[Işık|x]] [[IŞIK]]', titleKey('ışık'), 'Yol'), '[[Yol|x]] [[Yol]]')
  assert.equal(linkMention('planlar [[Plan]] ve plan.', 'Plan'), 'planlar [[Plan]] ve [[plan]].')
  assert.equal(linkMention('bir ışik var', 'Işık'), 'bir [[ışik]] var')
  assert.equal(linkMention('bu cizgi', 'Çizgi'), 'bu [[Çizgi|cizgi]]')
  assert.equal(findMention('`plan`', 'plan'), null)
  assert.equal(cleanTitle(' [a]|b '), 'a b')
})

test('tasks are the checkbox lines outside code', () => {
  assert.deepEqual(taskLines('- [ ] a\n```\n- [ ] b\n```\n* [x] c\n- [ ] '), [
    { line: 0, done: false, text: 'a' },
    { line: 4, done: true, text: 'c' },
  ])
})

test('days, months, weeks and zones', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28')
  assert.equal(monday('2027-01-03'), '2026-12-28')
  assert.equal(weekNumber('2026-12-29'), 53)
  assert.equal(weekNumber('2027-01-04'), 1)
  assert.equal(momentOf('2026-07-01', '09:00', 'Europe/Berlin').toISOString(), '2026-07-01T07:00:00.000Z')
  assert.equal(wallClock(new Date('2026-12-29T22:30:00Z'), 'Europe/Istanbul'), '2026-12-30T01:30')
  assert.equal(daysBetween('2026-12-29', '2027-01-01'), 3)
  assert.equal(dayLabel('2026-12-29', '2026-12-29'), 'Today')
  assert.equal(dayLabel('2026-12-30', '2026-12-29'), 'Tomorrow')
  assert.equal(dayLabel('2026-12-28', '2026-12-29'), 'Yesterday')
})

test('checkLine, plain, taskTitle, excerptOf and word count', () => {
  assert.equal(checkLine('- [ ] bir\n- [x] iki', 0, true), '- [x] bir\n- [x] iki')
  assert.equal(checkLine('- [ ] bir\n- [x] iki', 1, false), '- [ ] bir\n- [ ] iki')
  assert.equal(plain('[[Uzun|Kısa]] **kalın** `kod` [bağ](https://x.test)'), 'Kısa kalın kod bağ')
  assert.equal(taskTitle('[[Proje]] kontrol #acil'), 'Proje kontrol')
  assert.equal(excerptOf('# Başlık\n---\nİlk **cümle** burada.'), 'İlk cümle burada.')
  assert.equal(countWords('Türkçe 3 kelime'), 3)
})
