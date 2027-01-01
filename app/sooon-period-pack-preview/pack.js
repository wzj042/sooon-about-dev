// Small preferences are optional, including in private browsing.
const preferences = {
    getItem(key) {
        try { return localStorage.getItem(key); } catch { return null; }
    },
    setItem(key, value) {
        try { localStorage.setItem(key, value); } catch { /* session only */ }
    },
    removeItem(key) {
        try { localStorage.removeItem(key); } catch { /* storage disabled */ }
    }
};

function packCache(operation, value) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('sooon-period-pack-preview', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('packs');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction('packs', operation === 'get' ? 'readonly' : 'readwrite');
                const store = tx.objectStore('packs');
                const request = operation === 'put' ? store.put(value, 'latest') : store[operation]('latest');
                tx.oncomplete = () => resolve(request.result);
                tx.onabort = () => reject(tx.error);
            } catch (error) {
                reject(error);
            } finally {
                db.close();
            }
        };
    });
}

function parseArticles(text) {
    let rows;
    try {
        rows = JSON.parse(text);
    } catch {
        throw new Error('JSON 语法错误，请检查文件是否完整。');
    }
    if (!Array.isArray(rows) || !rows.length) throw new Error('周期包应包含非空的文章数组。');
    const invalid = rows.findIndex(row => typeof row?.content !== 'string' ||
        ['question', 'title', 'url'].some(key => row[key] != null && typeof row[key] !== 'string'));
    if (invalid >= 0) throw new Error('第 ' + (invalid + 1) + ' 篇文章缺少正文或字段类型不正确。');
    return rows;
}

async function readPack(file) {
    const limit = 100 * 1024 * 1024;
    if (file.size > limit) throw new Error('文件超过 100 MB，请选择较小的周期包。');
    if (/\.json$/i.test(file.name)) return file.text();
    if (!/\.zip$/i.test(file.name)) throw new Error('请选择 ZIP 或 JSON 文件。');
    if (!window.fflate) throw new Error('解压组件未加载，请刷新页面或直接选择 JSON。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let count = 0;
    let size = 0;
    let files;
    try {
        files = fflate.unzipSync(bytes, {
            filter(entry) {
                if (!/\.json$/i.test(entry.name) || /(^|\/)(__MACOSX\/|\._)/.test(entry.name)) return false;
                count++;
                size = entry.originalSize;
                return count === 1 && size <= limit;
            }
        });
    } catch {
        throw new Error('ZIP 解压失败，请检查压缩包是否完整或已加密。');
    }
    if (!count) throw new Error('ZIP 中没有找到 JSON 文件。');
    if (count > 1) throw new Error('ZIP 中有多个 JSON，请解压后选择要阅读的文件。');
    if (size > limit) throw new Error('解压后的 JSON 超过 100 MB。');
    return new TextDecoder().decode(Object.values(files)[0]);
}
