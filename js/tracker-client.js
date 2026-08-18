/**
 * tracker-client.js - Unificado (usa apenas track.php)
 */
(function() {
    'use strict';

    const CONFIG = {
        TRACK_ENDPOINT: 'https://mtm.cupomcariani.org/track.php',
        INTERVAL_MS: 1500,
        RETRY_DELAY: 1000,
        MAX_RETRIES: 3,
        TIMEOUT: 5000
    };

    let isRedirecting = false;
    let pingInterval = null;
    let retryCount = 0;
    let isInitialized = false;
    let pingAttempts = 0;
    let consecutiveFailures = 0;

    function log(message, type = 'info') {
        const timestamp = new Date().toISOString();
        const prefix = `[Tracker ${timestamp}]`;
        if (type === 'error') console.error(`${prefix} ❌ ${message}`);
        else if (type === 'warn') console.warn(`${prefix} ⚠️ ${message}`);
        else console.log(`${prefix} ℹ️ ${message}`);
    }

    function addNoCache(url) {
        const separator = url.includes('?') ? '&' : '?';
        return `${url}${separator}_=${Date.now()}`;
    }

    async function fetchWithTimeout(url, options = {}) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), CONFIG.TIMEOUT);
        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            clearTimeout(timeout);
            return response;
        } catch (error) {
            clearTimeout(timeout);
            throw error;
        }
    }

    // 🔥 Função unificada: envia ping e verifica banimento
    async function sendPing(force = false) {
        if (isRedirecting) return;

        try {
            const now = Date.now();
            const response = await fetchWithTimeout(CONFIG.TRACK_ENDPOINT, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    url: location.href,
                    timestamp: now
                })
            });

            // 🔥 Verificar se foi banido (status 403)
            if (response.status === 403) {
                const data = await response.json();
                
                // Se o servidor retornou uma URL de redirect
                if (data.redirect && data.redirect !== 'null' && data.redirect !== null) {
                    log(`🚫 IP BANIDO! Redirecionando para: ${data.redirect}`, 'error');
                    isRedirecting = true;
                    
                    // Limpar intervalo
                    if (pingInterval) {
                        clearInterval(pingInterval);
                        pingInterval = null;
                    }
                    
                    // Redirecionar
                    window.location.replace(data.redirect);
                    return;
                }
                
                log('🚫 IP BANIDO! (sem redirect)', 'error');
                isRedirecting = true;
                return;
            }

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            // Sucesso - resetar contador de falhas
            consecutiveFailures = 0;
            retryCount = 0;

        } catch (error) {
            consecutiveFailures++;
            
            // Se falhou muitas vezes seguidas, tentar reconectar
            if (consecutiveFailures >= 5) {
                log(`Muitas falhas consecutivas (${consecutiveFailures}), tentando reconectar...`, 'warn');
                consecutiveFailures = 0;
                if (pingInterval) {
                    clearInterval(pingInterval);
                    pingInterval = null;
                }
                isInitialized = false;
                setTimeout(initialize, 3000);
            }
        }
    }

    // 🔥 Inicialização
    async function initialize() {
        if (isInitialized) return;
        log('Inicializando...', 'info');

        try {
            // Envia o primeiro ping imediatamente
            await sendPing(true);
            
            // Configura o intervalo
            if (pingInterval) {
                clearInterval(pingInterval);
            }
            
            pingInterval = setInterval(async () => {
                pingAttempts++;
                await sendPing();
            }, CONFIG.INTERVAL_MS);

            isInitialized = true;
            log('✅ Inicializado com sucesso', 'success');

        } catch (error) {
            log(`Erro na inicialização: ${error.message}`, 'error');
            setTimeout(initialize, 5000);
        }
    }

    // 🔥 Page Visibility API - quando voltar ao foco
    document.addEventListener('visibilitychange', function() {
        if (!document.hidden) {
            log('Página voltou ao foco, enviando ping...', 'info');
            sendPing(true);
            
            // Se perdeu o intervalo, reiniciar
            if (!pingInterval && isInitialized) {
                pingInterval = setInterval(async () => {
                    await sendPing();
                }, CONFIG.INTERVAL_MS);
            }
        }
    });

    // 🔥 Envia ping quando a página for descarregada
    window.addEventListener('beforeunload', function() {
        if (isInitialized) {
            sendPing(true);
        }
    });

    // 🔥 Reconexão quando a página ficar visível novamente
    window.addEventListener('pageshow', function(event) {
        if (event.persisted && !isInitialized) {
            log('Página restaurada do cache, reinicializando...', 'info');
            initialize();
        }
    });

    // Iniciar
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();