/**
 * Configuración del formulario — Vencimientos por Dominio
 */
window.VENCIMIENTOS_CONFIG = {
  // Pegá acá la URL "/exec" de tu implementación web de Google Apps Script
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbxr6PxB4IcvHAISGZ3-zvBtvBO_ZmczUQfjMp8ALCTlLydr9gzxwI0evGmMOym_XyjR/exec',

  // Compresión automática de fotos antes de subir (lado máximo en px y calidad JPEG)
  IMAGE_MAX_SIDE: 1400,
  IMAGE_QUALITY: 0.78,
  MAX_PHOTOS: 10,

  // Días previos para marcar un vencimiento como "Por vencer"
  WARN_DAYS_BEFORE_EXPIRY: 30,

  // Tiempos de espera para red móvil (en milisegundos)
  LOOKUP_TIMEOUT_MS: 12000,
  SUBMIT_TIMEOUT_MS: 60000,
};
