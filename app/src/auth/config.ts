// Supabaseの接続先（POC-09・POC-10と同じプロジェクト jazz-phrase-lab）。
// どちらも公開してよい値（publishable key は sb_publishable_ で始まる。データはRLSと許可リストで守る）。
// secret key（sb_secret_ で始まる）は絶対にここに書かない。
export const SUPABASE = {
  url: 'https://zzfbnzvrrbmnmujxytji.supabase.co',
  publishableKey: 'sb_publishable_WbQH_VZ-sETrnO2ePHPkNA_HnroG6tr',
} as const;
