import { config } from '../config.js';

export interface SmsProvider {
  sendCode(phone: string, code: string): Promise<void>;
}

class MockSmsProvider implements SmsProvider {
  async sendCode(phone: string, code: string): Promise<void> {
    // In dev: print to stdout so developer can grab the code
    console.log(`\n📱 SMS CODE for +${phone}: ${code}\n`);
  }
}

class TwilioSmsProvider implements SmsProvider {
  async sendCode(phone: string, code: string): Promise<void> {
    const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = config;
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
      throw new Error('Twilio credentials not configured');
    }

    const body = `Ваш код Slovo: ${code}. Никому не сообщайте этот код.`;
    const url = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: `+${phone}`, From: TWILIO_FROM_NUMBER, Body: body }).toString(),
    });

    if (!res.ok) {
      throw new Error(`Twilio error: ${res.status}`);
    }
  }
}

export const sms: SmsProvider =
  config.SMS_PROVIDER === 'twilio' ? new TwilioSmsProvider() : new MockSmsProvider();
