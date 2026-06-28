import { Client } from '@neondatabase/serverless';

export function getDbClient(connectionString: string) {
  const client = new Client(connectionString);
  return client;
}

export async function query(client: Client, text: string, values?: any[]) {
  if (!(client as any)._connected) {
    await client.connect();
    (client as any)._connected = true;
  }
  return client.query(text, values);
}
