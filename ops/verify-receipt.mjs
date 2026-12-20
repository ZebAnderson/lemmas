import { readFileSync, statSync } from 'node:fs';
import { verifyReceipt } from '../lib/receipts.mjs';

const [file, externalRoot] = process.argv.slice(2);
if (!file || statSync(file).size > 500000) throw Error('Provide a receipt JSON file of up to 500 KB.');
const receipt = JSON.parse(readFileSync(file, 'utf8'));
const root = verifyReceipt(receipt, externalRoot);
console.log(
  'Record',
  receipt.record.id,
  'matches the',
  receipt.day,
  'UTC batch of',
  receipt.count,
  'entries.',
);
console.log('SHA-256', root);
console.log(
  externalRoot
    ? 'The supplied external root matches. Verify its source and date independently.'
    : 'Local consistency only. No independent timestamp was checked.',
);
console.log('This checks inclusion. It does not run Lean or authenticate the contributor.');
