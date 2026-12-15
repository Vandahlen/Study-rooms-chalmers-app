module.exports = {
  presets: ['@react-native/babel-preset'],
  // Reads SUPABASE_URL / SUPABASE_ANON_KEY from .env as `@env` (same as agila).
  plugins: [['module:react-native-dotenv']],
};
