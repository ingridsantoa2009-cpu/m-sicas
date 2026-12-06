// =====================================================
// MEU PLAYER — APP.JS
// =====================================================

const DB_NAME = "MeuPlayerDB";
const DB_VERSION = 1;
const STORE = "musicas";

// =====================================================
// CONEXÃO COM SUPABASE
// =====================================================

const SUPABASE_URL = "https://rzoxuftpnwtnroyiixrm.supabase.co";
const SUPABASE_KEY = "sb_publishable_lc0o72V2xAEvNKhcO84QKw_EKoU7x7U";

// Coloque aqui o MESMO código que já está configurado
// no segredo PLAYER_ACCESS_CODE do Supabase.
// Não é necessário alterar o segredo da Edge Function.
const PLAYER_ACCESS_CODE = "ingridvitoriaalvesdossantos";

async function chamarSupabase(acao, dados = {}) {
  const resposta = await fetch(
    `${SUPABASE_URL}/functions/v1/acesso-player`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_KEY
      },
      body: JSON.stringify({
        codigo: PLAYER_ACCESS_CODE,
        acao,
        dados
      })
    }
  );

  let resultado;

  try {
    resultado = await resposta.json();
  } catch {
    throw new Error("O servidor retornou uma resposta inválida.");
  }

  if (!resposta.ok) {
    throw new Error(
      resultado.erro || `Erro do servidor (${resposta.status}).`
    );
  }

  return resultado;
}

// =====================================================
// VARIÁVEIS
// =====================================================

let db;
let songs = [];
let currentSong = null;
let currentPlaylist = null;
let currentLibraryTab = "all";
let shuffle = false;
let toastTimer;
let sincronizando = false;

const audio = document.getElementById("audio");

// =====================================================
// BANCO LOCAL — INDEXEDDB
// =====================================================

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = event => {
      const database = event.target.result;

      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE, {
          keyPath: "id"
        });
      }
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

function saveSong(song) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");

    transaction.objectStore(STORE).put(song);

    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function deleteSong(id) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");

    transaction.objectStore(STORE).delete(id);

    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

function getAllSongs() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

// =====================================================
// AVISOS
// =====================================================

function showToast(message) {
  const toast = document.getElementById("toast");

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3500);
}

// =====================================================
// UTILITÁRIOS
// =====================================================

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function cleanName(filename) {
  return filename.replace(/\.[^/.]+$/, "");
}

function getExtension(filename) {
  const match = filename.match(/\.([^.]+)$/);
  return match ? match[1].toLowerCase() : "mp3";
}

function getFileType(type, extension) {
  if (type) return type;

  const types = {
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    wav: "audio/wav",
    ogg: "audio/ogg",
    flac: "audio/flac",
    aac: "audio/aac"
  };

  return types[extension] || "audio/mpeg";
}

// =====================================================
// SINCRONIZAÇÃO COM A NUVEM
// =====================================================

async function sincronizarNuvem() {
  if (sincronizando) return;

  sincronizando = true;

  try {
    const resultado = await chamarSupabase("listar");

    const musicasNuvem = resultado.musicas || [];

    let baixadas = 0;

    for (const musica of musicasNuvem) {
      try {
        const locais = await getAllSongs();

        const jaExiste = locais.some(song =>
          song.cloudId === musica.id ||
          song.remotePath === musica.caminho_arquivo
        );

        if (jaExiste) continue;

        // Solicita endereço temporário para baixar
        const download = await chamarSupabase("baixar", {
          caminho_arquivo: musica.caminho_arquivo
        });

        if (!download.url) {
          throw new Error("Endereço de download não recebido.");
        }

        const resposta = await fetch(download.url);

        if (!resposta.ok) {
          throw new Error(
            `Falha ao baixar música (${resposta.status}).`
          );
        }

        const blob = await resposta.blob();

        const nomeArquivo =
          musica.titulo || "Música";

        const extensao = getExtension(
          musica.caminho_arquivo
        );

        const tipo = getFileType(
          musica.tipo_arquivo,
          extensao
        );

        const arquivo = new File(
          [blob],
          `${nomeArquivo}.${extensao}`,
          { type: tipo }
        );

        const song = {
          id: crypto.randomUUID(),
          title: musica.titulo || "Música sem título",
          artist: musica.artista || "Artista desconhecido",
          album: "Minha biblioteca",
          file: arquivo,
          favorite: Boolean(musica.favorita),
          addedAt: musica.adicionada_em
            ? new Date(musica.adicionada_em).getTime()
            : Date.now(),
          playlists: [],
          remotePath: musica.caminho_arquivo,
          cloudId: musica.id
        };

        await saveSong(song);

        baixadas++;

      } catch (erro) {
        console.error(
          "Não foi possível sincronizar esta música:",
          musica.titulo,
          erro
        );
      }
    }

    if (baixadas > 0) {
      console.log(`${baixadas} música(s) baixada(s) da nuvem.`);
    }

  } catch (erro) {
    console.error("Erro na sincronização:", erro);
    showToast("Não foi possível sincronizar com a nuvem.");
  } finally {
    sincronizando = false;
  }

  await refreshSongs();
}

// =====================================================
// IMPORTAR MÚSICAS
// =====================================================

async function importFiles(fileList) {
  const files = Array.from(fileList).filter(file =>
    file.type.startsWith("audio/") ||
    /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(file.name)
  );

  if (!files.length) {
    showToast("Nenhum arquivo de áudio encontrado.");
    return;
  }

  let importadas = 0;
  let enviadas = 0;
  let ultimoErro = "";

  showToast("Adicionando músicas...");

  for (const file of files) {
    const extensao = getExtension(file.name);

    const song = {
      id: crypto.randomUUID(),
      title: cleanName(file.name),
      artist: "Artista desconhecido",
      album: "Minha biblioteca",
      file,
      favorite: false,
      addedAt: Date.now(),
      playlists: [],
      remotePath: null,
      cloudId: null
    };

    // Primeiro salva no aparelho.
    // Assim, a música não é perdida se a nuvem falhar.
    try {
      await saveSong(song);
      importadas++;
    } catch (erro) {
      console.error("Erro ao salvar localmente:", erro);
      showToast("Não foi possível salvar uma música no aparelho.");
      continue;
    }

    // Depois tenta enviar para a nuvem.
    try {
      const preparacao = await chamarSupabase("preparar-envio");

      if (!preparacao.url || !preparacao.caminho) {
        throw new Error("O servidor não forneceu o endereço de envio.");
      }

      const tipo = getFileType(file.type, extensao);

      const envio = await fetch(preparacao.url, {
        method: "PUT",
        headers: {
          "Content-Type": tipo
        },
        body: file
      });

      if (!envio.ok) {
        const detalhe = await envio.text();

        throw new Error(
          `Storage ${envio.status}: ${detalhe}`
        );
      }

      const cadastro = await chamarSupabase("salvar-musica", {
        titulo: song.title,
        artista: song.artist,
        caminho_arquivo: preparacao.caminho,
        tamanho_arquivo: file.size,
        tipo_arquivo: tipo
      });

      song.remotePath = preparacao.caminho;
      song.cloudId = cadastro.musica.id;

      await saveSong(song);

      enviadas++;

    } catch (erro) {
      console.error("Erro ao enviar para a nuvem:", erro);
      ultimoErro = erro.message;
    }
  }

  await refreshSongs();

  if (enviadas === files.length) {
    showToast(`${enviadas} música(s) sincronizada(s)!`);
  } else if (enviadas > 0) {
    showToast(
      `${importadas} salva(s) no aparelho. ${enviadas} na nuvem.`
    );
  } else {
    showToast(
      `${importadas} salva(s) localmente. Falha na nuvem.`
    );
  }

  if (ultimoErro) {
    console.error("Detalhe da falha:", ultimoErro);
  }
}

// =====================================================
// ATUALIZAR BIBLIOTECA
// =====================================================

async function refreshSongs() {
  songs = await getAllSongs();

  songs.sort((a, b) =>
    (b.addedAt || 0) - (a.addedAt || 0)
  );

  renderAll();
}

// =====================================================
// RENDERIZAÇÃO GERAL
// =====================================================

function renderAll() {
  renderHome();
  renderLibrary();
  renderFavorites();

  const searchInput = document.getElementById("searchInput");

  renderSearch(searchInput ? searchInput.value : "");

  renderPlaylist();
}

// =====================================================
// ELEMENTO DE MÚSICA
// =====================================================

function createTrackElement(song, index) {
  const row = document.createElement("div");
  row.className = "track spotify-track";

  const cover = document.createElement("div");
  cover.className = "track-cover";
  cover.textContent = "♫";

  const info = document.createElement("div");
  info.className = "track-info";

  const title = document.createElement("strong");
  title.textContent = song.title;

  const artist = document.createElement("span");
  artist.textContent =
    song.artist || "Artista desconhecido";

  info.append(title, artist);

  const play = document.createElement("button");
  play.className = "track-play";
  play.textContent = "▶";
  play.title = "Reproduzir";

  play.addEventListener("click", event => {
    event.stopPropagation();
    playSong(song.id);
  });

  const like = document.createElement("button");
  like.className = "track-like";
  like.textContent = song.favorite ? "♥" : "♡";
  like.title = "Favoritar";

  if (song.favorite) like.classList.add("liked");

  like.addEventListener("click", event => {
    event.stopPropagation();
    toggleLike(song.id);
  });

  const more = document.createElement("button");
  more.className = "track-more";
  more.textContent = "⋯";
  more.title = "Mais opções";

  more.addEventListener("click", event => {
    event.stopPropagation();
    songOptions(song.id);
  });

  row.append(cover, info, play, like, more);

  row.addEventListener("click", () => playSong(song.id));

  return row;
}

// =====================================================
// PÁGINA INICIAL
// =====================================================

function renderHome() {
  const quick = document.getElementById("quickGrid");
  const mixes = document.getElementById("mixCards");
  const recent = document.getElementById("recentList");
  const empty = document.getElementById("emptyHome");

  quick.innerHTML = "";
  mixes.innerHTML = "";
  recent.innerHTML = "";

  empty.style.display = songs.length ? "none" : "block";

  const collections = [
    {
      title: "Todas as músicas",
      description: `${songs.length} músicas`,
      icon: "♫",
      action: () => {
        currentLibraryTab = "songs";
        showPage("libraryPage");
      }
    },
    {
      title: "Músicas curtidas",
      description: `${
        songs.filter(song => song.favorite).length
      } favoritas`,
      icon: "♥",
      action: () => showPage("favoritesPage")
    }
  ];

  collections.forEach(collection => {
    const card = document.createElement("div");
    card.className = "card";

    const cover = document.createElement("div");
    cover.className = "cover";
    cover.textContent = collection.icon;

    const title = document.createElement("strong");
    title.textContent = collection.title;

    const description = document.createElement("span");
    description.textContent = collection.description;

    card.append(cover, title, description);
    card.addEventListener("click", collection.action);

    mixes.appendChild(card);
  });

  songs.forEach(song => {
    const card = document.createElement("div");
    card.className = "card music-card";

    const cover = document.createElement("div");
    cover.className = "cover";
    cover.textContent = "♫";

    const title = document.createElement("strong");
    title.textContent = song.title;

    const artist = document.createElement("span");
    artist.textContent =
      song.artist || "Artista desconhecido";

    const play = document.createElement("button");
    play.className = "music-play-button";
    play.textContent = "▶";
    play.title = "Reproduzir";

    play.addEventListener("click", event => {
      event.stopPropagation();
      playSong(song.id);
    });

    card.append(cover, title, artist, play);

    card.addEventListener("click", () => playSong(song.id));

    quick.appendChild(card);
  });

  songs.slice(0, 8).forEach((song, index) => {
    recent.appendChild(createTrackElement(song, index));
  });
}

// =====================================================
// BIBLIOTECA
// =====================================================

function createLibraryTrackElement(song) {
  const row = document.createElement("div");
  row.className = "library-track";

  const cover = document.createElement("div");
  cover.className = "library-track-cover";
  cover.textContent = "♫";

  const info = document.createElement("div");
  info.className = "library-track-info";

  const title = document.createElement("strong");
  title.textContent = song.title;

  const artist = document.createElement("span");
  artist.textContent =
    song.artist || "Artista desconhecido";

  info.append(title, artist);

  const play = document.createElement("button");
  play.className = "library-track-play";
  play.textContent = "▶";
  play.title = "Reproduzir";

  play.addEventListener("click", event => {
    event.stopPropagation();
    playSong(song.id);
  });

  const like = document.createElement("button");
  like.className = "library-track-action";
  like.textContent = song.favorite ? "♥" : "♡";
  like.title = "Favoritar";

  if (song.favorite) like.classList.add("liked");

  like.addEventListener("click", event => {
    event.stopPropagation();
    toggleLike(song.id);
  });

  const more = document.createElement("button");
  more.className = "library-track-action";
  more.textContent = "⋯";
  more.title = "Mais opções";

  more.addEventListener("click", event => {
    event.stopPropagation();
    songOptions(song.id);
  });

  row.append(cover, info, play, like, more);

  row.addEventListener("click", () => playSong(song.id));

  return row;
}

function renderLibrary() {
  const container = document.getElementById("libraryContent");
  const empty = document.getElementById("libraryEmpty");

  container.innerHTML = "";

  if (currentLibraryTab === "playlists") {
    const playlists = getPlaylists();

    playlists.forEach(playlist => {
      const row = document.createElement("div");
      row.className = "track";

      const cover = document.createElement("div");
      cover.className = "track-cover";
      cover.textContent = "♫";

      const info = document.createElement("div");
      info.className = "track-info";

      const title = document.createElement("strong");
      title.textContent = playlist.name;

      const count = document.createElement("span");
      count.textContent = `${playlist.songIds.length} músicas`;

      info.append(title, count);

      const open = document.createElement("button");
      open.textContent = "›";

      open.addEventListener("click", () =>
        openPlaylist(playlist.id)
      );

      row.append(cover, info, open);
      container.appendChild(row);
    });

    empty.style.display =
      playlists.length ? "none" : "block";

    return;
  }

  let filtered = songs;

  if (currentLibraryTab === "favorites") {
    filtered = songs.filter(song => song.favorite);
  }

  filtered.forEach(song => {
    container.appendChild(
      createLibraryTrackElement(song)
    );
  });

  empty.style.display =
    filtered.length ? "none" : "block";
}

// =====================================================
// FAVORITAS
// =====================================================

function renderFavorites() {
  const container = document.getElementById("favoriteList");
  const empty = document.getElementById("favoriteEmpty");

  container.innerHTML = "";

  const favorites = songs.filter(song => song.favorite);

  favorites.forEach((song, index) => {
    container.appendChild(
      createTrackElement(song, index)
    );
  });

  empty.style.display =
    favorites.length ? "none" : "block";
}

// =====================================================
// PESQUISA
// =====================================================

function renderSearch(query = "") {
  const container = document.getElementById("searchResults");
  const hint = document.getElementById("searchHint");

  container.innerHTML = "";

  const term = query.trim().toLowerCase();

  const results = songs.filter(song =>
    (song.title || "").toLowerCase().includes(term) ||
    (song.artist || "").toLowerCase().includes(term) ||
    (song.album || "").toLowerCase().includes(term)
  );

  results.forEach((song, index) => {
    container.appendChild(
      createTrackElement(song, index)
    );
  });

  hint.style.display =
    results.length ? "none" : "block";
}

// =====================================================
// NAVEGAÇÃO
// =====================================================

function showPage(pageId) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  const target = document.getElementById(pageId);

  if (target) target.classList.add("active");

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageId
    );
  });

  renderAll();
}

// =====================================================
// REPRODUÇÃO
// =====================================================

async function playSong(id) {
  const song = songs.find(item => item.id === id);

  if (!song || !song.file) {
    showToast("Arquivo de música não encontrado neste aparelho.");
    return;
  }

  currentSong = song;

  if (audio.dataset.songId !== song.id) {
    if (audio.src && audio.src.startsWith("blob:")) {
      URL.revokeObjectURL(audio.src);
    }

    audio.src = URL.createObjectURL(song.file);
    audio.dataset.songId = song.id;
  }

  document.getElementById("nowTitle").textContent =
    song.title;

  document.getElementById("nowArtist").textContent =
    song.artist || "Artista desconhecido";

  document.getElementById("likeCurrent").textContent =
    song.favorite ? "♥" : "♡";

  try {
    await audio.play();
  } catch (error) {
    showToast("Não foi possível reproduzir esta música.");
    console.error(error);
  }
}

function togglePlay() {
  if (!currentSong) {
    if (songs.length) {
      playSong(songs[0].id);
    } else {
      showToast("Adicione músicas primeiro.");
    }

    return;
  }

  if (audio.paused) {
    audio.play();
  } else {
    audio.pause();
  }
}

function nextSong(direction = 1) {
  if (!songs.length) return;

  let index = songs.findIndex(
    song => song.id === currentSong?.id
  );

  if (shuffle) {
    index = Math.floor(Math.random() * songs.length);
  } else {
    index = (index + direction + songs.length) % songs.length;
  }

  playSong(songs[index].id);
}

// =====================================================
// FAVORITAR
// =====================================================

async function toggleLike(id) {
  const song = songs.find(item => item.id === id);

  if (!song) return;

  song.favorite = !song.favorite;

  await saveSong(song);
  await refreshSongs();

  if (currentSong?.id === id) {
    document.getElementById("likeCurrent").textContent =
      song.favorite ? "♥" : "♡";
  }
}

// =====================================================
// PLAYLISTS
// =====================================================

function getPlaylists() {
  try {
    return JSON.parse(
      localStorage.getItem("playlists") || "[]"
    );
  } catch {
    return [];
  }
}

function savePlaylists(playlists) {
  localStorage.setItem(
    "playlists",
    JSON.stringify(playlists)
  );
}

function createPlaylist() {
  const name = prompt("Qual será o nome da playlist?");

  if (!name || !name.trim()) return;

  const playlists = getPlaylists();

  const playlist = {
    id: crypto.randomUUID(),
    name: name.trim(),
    songIds: []
  };

  playlists.push(playlist);
  savePlaylists(playlists);

  showToast("Playlist criada!");

  currentLibraryTab = "playlists";
  showPage("libraryPage");
}

function openPlaylist(id) {
  currentPlaylist = id;
  showPage("playlistPage");
}

function renderPlaylist() {
  if (!currentPlaylist) return;

  const playlist = getPlaylists().find(item =>
    item.id === currentPlaylist
  );

  if (!playlist) return;

  document.getElementById("playlistTitle").textContent =
    playlist.name;

  const container = document.getElementById("playlistTracks");
  const empty = document.getElementById("playlistEmpty");

  container.innerHTML = "";

  const playlistSongs = playlist.songIds
    .map(id => songs.find(song => song.id === id))
    .filter(Boolean);

  playlistSongs.forEach((song, index) => {
    const row = createTrackElement(song, index);

    const remove = document.createElement("button");
    remove.textContent = "−";
    remove.title = "Remover da playlist";

    remove.addEventListener("click", () => {
      playlist.songIds = playlist.songIds.filter(
        id => id !== song.id
      );

      savePlaylists(
        getPlaylists().map(item =>
          item.id === playlist.id ? playlist : item
        )
      );

      renderPlaylist();
    });

    row.appendChild(remove);
    container.appendChild(row);
  });

  empty.style.display =
    playlistSongs.length ? "none" : "block";
}

function songOptions(id) {
  const song = songs.find(item => item.id === id);

  if (!song) return;

  const playlists = getPlaylists();

  if (!playlists.length) {
    showToast("Crie uma playlist primeiro.");
    return;
  }

  const options = playlists.map((playlist, index) =>
    `${index + 1}. ${playlist.name}`
  ).join("\n");

  const answer = prompt(
    `Adicionar "${song.title}" a qual playlist?\n\n${options}\n\nDigite o número:`
  );

  const index = Number(answer) - 1;
  const playlist = playlists[index];

  if (!playlist) return;

  if (!playlist.songIds.includes(song.id)) {
    playlist.songIds.push(song.id);
  }

  savePlaylists(playlists);

  showToast("Música adicionada à playlist!");
}

async function renameCurrentPlaylist() {
  if (!currentPlaylist) return;

  const playlists = getPlaylists();

  const playlist = playlists.find(
    item => item.id === currentPlaylist
  );

  if (!playlist) return;

  const name = prompt(
    "Novo nome da playlist:",
    playlist.name
  );

  if (!name || !name.trim()) return;

  playlist.name = name.trim();

  savePlaylists(playlists);
  renderPlaylist();
}

function deleteCurrentPlaylist() {
  if (!currentPlaylist) return;

  if (!confirm("Deseja excluir esta playlist?")) return;

  const playlists = getPlaylists().filter(
    item => item.id !== currentPlaylist
  );

  savePlaylists(playlists);

  currentPlaylist = null;

  showPage("libraryPage");

  showToast("Playlist excluída.");
}

// =====================================================
// EVENTOS DOS INPUTS
// =====================================================

function addInputListener(id) {
  const input = document.getElementById(id);

  if (!input) return;

  input.addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });
}

addInputListener("fileInput");
addInputListener("emptyFileInput");
addInputListener("libraryFileInput");

// =====================================================
// EVENTOS DA NAVEGAÇÃO
// =====================================================

document.querySelectorAll(".nav-item[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

document.querySelectorAll("[data-page]:not(.nav-item)").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

// =====================================================
// ABAS DA BIBLIOTECA
// =====================================================

document.querySelectorAll("[data-library]").forEach(button => {
  button.addEventListener("click", () => {
    currentLibraryTab = button.dataset.library;

    document.querySelectorAll("[data-library]").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

    renderLibrary();
  });
});

// =====================================================
// FILTROS
// =====================================================

document.querySelectorAll(".chip").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(chip => {
      chip.classList.remove("active");
    });

    button.classList.add("active");

    const filter = button.dataset.filter;

    if (filter === "favorites") {
      showPage("favoritesPage");
    } else if (filter === "music" || filter === "downloaded") {
      currentLibraryTab = "songs";
      showPage("libraryPage");
    } else {
      showPage("homePage");
    }
  });
});

// =====================================================
// PLAYLISTS — BOTÕES
// =====================================================

document.getElementById("createPlaylist")
  .addEventListener("click", createPlaylist);

document.getElementById("playlistPlay")
  .addEventListener("click", () => {
    const playlist = getPlaylists().find(
      item => item.id === currentPlaylist
    );

    if (!playlist) return;

    const firstSong = songs.find(song =>
      playlist.songIds.includes(song.id)
    );

    if (firstSong) playSong(firstSong.id);
  });

document.getElementById("renamePlaylist")
  .addEventListener("click", renameCurrentPlaylist);

document.getElementById("deletePlaylist")
  .addEventListener("click", deleteCurrentPlaylist);

// =====================================================
// PESQUISA
// =====================================================

document.getElementById("searchInput")
  .addEventListener("input", event => {
    renderSearch(event.target.value);
  });

// =====================================================
// CONTROLES DO PLAYER
// =====================================================

document.getElementById("playButton")
  .addEventListener("click", togglePlay);

document.getElementById("nextButton")
  .addEventListener("click", () => nextSong(1));

document.getElementById("prevButton")
  .addEventListener("click", () => nextSong(-1));

document.getElementById("likeCurrent")
  .addEventListener("click", () => {
    if (currentSong) toggleLike(currentSong.id);
  });

document.getElementById("shuffleButton")
  .addEventListener("click", () => {
    shuffle = !shuffle;

    document.getElementById("shuffleButton").style.color =
      shuffle ? "var(--green)" : "";

    showToast(
      shuffle
        ? "Modo aleatório ativado."
        : "Modo aleatório desativado."
    );
  });

document.getElementById("volume")
  .addEventListener("input", event => {
    audio.volume = Number(event.target.value);
  });

document.getElementById("seek")
  .addEventListener("input", event => {
    if (audio.duration) {
      audio.currentTime =
        (Number(event.target.value) / 1000) * audio.duration;
    }
  });

// =====================================================
// ATUALIZAÇÃO DO TEMPO
// =====================================================

audio.addEventListener("timeupdate", () => {
  const elapsed = document.getElementById("elapsed");
  const total = document.getElementById("total");
  const seek = document.getElementById("seek");
  const progress = document.getElementById("progressFill");

  elapsed.textContent = formatTime(audio.currentTime);
  total.textContent = formatTime(audio.duration);

  const percent = audio.duration
    ? (audio.currentTime / audio.duration) * 100
    : 0;

  seek.value = percent * 10;
  progress.style.width = `${percent}%`;
});

audio.addEventListener("ended", () => nextSong(1));

audio.addEventListener("play", () => {
  document.getElementById("playButton").textContent = "Ⅱ";
});

audio.addEventListener("pause", () => {
  document.getElementById("playButton").textContent = "▶";
});

// =====================================================
// INICIALIZAÇÃO
// =====================================================

async function startApp() {
  try {
    await openDatabase();

    // Mostra primeiro o que já está salvo no aparelho.
    await refreshSongs();

    audio.volume = 0.8;

    // Depois sincroniza com a nuvem.
    await sincronizarNuvem();

  } catch (error) {
    console.error("Erro ao iniciar o aplicativo:", error);

    showToast("Erro ao abrir sua biblioteca.");
  }

  if (
    "serviceWorker" in navigator &&
    location.protocol !== "file:"
  ) {
    navigator.serviceWorker.register("./service-worker.js")
      .catch(error => {
        console.error("Erro no Service Worker:", error);
      });
  }
}

startApp();
