export function waitForServer(child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const finish = (error) => {
      clearTimeout(timer);
      child.stdout.off('data', ready);
      child.off('error', failed);
      child.off('exit', exited);
      if (error) reject(error);
      else resolve();
    };
    const ready = (chunk) => {
      output = (output + String(chunk)).slice(-4096);
      if (output.includes('Nirman running on')) finish();
    };
    const failed = (error) => finish(error);
    const exited = (code) => finish(Error('Fixture server exited before readiness: ' + code));
    const timer = setTimeout(() => finish(Error('Fixture server readiness timed out')), timeoutMs);
    child.stdout.on('data', ready);
    child.once('error', failed);
    child.once('exit', exited);
  });
}
