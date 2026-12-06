import test from 'node:test';
import assert from 'node:assert/strict';
import {compareMemoryDates,memoryPeriod,memoryYear,UNDATED} from '../public/family-dates.js';

test('explicit capture periods preserve ranges, decades and supplied season years',()=>{
  assert.equal(memoryYear('Christmas 2014'),'2014');
  assert.equal(memoryYear('1990s'),'1990s');
  assert.deepEqual(memoryPeriod('Summer 2001 through 2003'),{label:'2001–2003',start:2001,end:2003});
  assert.equal(memoryYear('2001 a 2003'),'2001–2003');
  assert.equal(memoryYear('2003–2001'),UNDATED);
  assert.equal(memoryYear('2001 or 2003'),UNDATED);
  assert.equal(memoryYear('2095–2099'),UNDATED);
  assert.equal(memoryYear(''),UNDATED);
  assert.equal(memoryYear('unknown'),UNDATED);
  assert.deepEqual(['unknown','2002','2012','2000–2005','1980s',''].sort(compareMemoryDates),['1980s','2000–2005','2002','2012','unknown','']);
});
