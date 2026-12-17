import process from 'node:process';
import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';

export async function terminal(action) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Private terminal required');
  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  async function secret(label) {
    process.stdout.write(label);
    hidden = true;
    try {
      return await input.question('');
    } finally {
      hidden = false;
      process.stdout.write('\n');
    }
  }
  try {
    return await action(input, secret);
  } finally {
    input.close();
  }
}
