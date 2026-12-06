const DB_NAME = "MeuPlayerDB";
const DB_VERSION = 1;
const STORE = "musicas";

// =====================================
// CONEXÃO COM SUPABASE
// =====================================

const SUPABASE_URL = "https://rzoxuftpnwtnroyiixrm.supabase.co";
const SUPABASE_KEY = "sb_publishable_lc0o72V2xAEvNKhcO84QKw_EKoU7x7U";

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

  const resultado = await resposta.json();

  if (!resposta.ok) {
    throw new Error(resultado.erro || "Erro ao conectar ao servidor.");
  }

  return resultado;
}

let db;
let songs = [];
let currentSong = null;
let currentPlaylist = null;
let currentLibraryTab = "all";
let shuffle = false;
let toastTimer;

const audio = document.getElementById("audio");
async function testarConexao() {
  try {
    const resultado = await chamarSupabase("listar");
    console.log("Conexão funcionando!", resultado);
    showToast("Conectado à nuvem!");
  } catch (erro) {
  console.error("Erro na conexão:", erro);
  showToast("Erro ao conectar à nuvem.");
  showToast(erro.message);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = event => {
      const database = event.target.result;

      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveSong(song) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).put(song);

    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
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

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function showToast(message) {
  const toast = document.getElementById("toast");

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2500);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function cleanName(filename) {
  return filename.replace(/\.[^/.]+$/, "");
}

async function importFiles(fileList) {
  const files = Array.from(fileList).filter(file =>
    file.type.startsWith("audio/") ||
    /\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(file.name)
  );

  if (!files.length) {
    showToast("Nenhum arquivo de áudio encontrado.");
    return;
  }

  let imported = 0;
  let uploaded = 0;
  let ultimoErroNuvem = "";

  for (const file of files) {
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

    try {
      const preparacao = await chamarSupabase("preparar-envio");

      if (!preparacao.url || !preparacao.caminho) {
        throw new Error("O servidor não forneceu o endereço de envio.");
      }

      const envio = await fetch(preparacao.url, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "audio/mpeg"
        },
        body: file
      });

      if (!envio.ok) {
        const detalhe = await envio.text();
        throw new Error(
          `Storage (${envio.status}): ${detalhe || "Falha no envio."}`
        );
      }

      const cadastro = await chamarSupabase("salvar-musica", {
        titulo: song.title,
        artista: song.artist,
        caminho_arquivo: preparacao.caminho,
        tamanho_arquivo: file.size,
        tipo_arquivo: file.type || "audio/mpeg"
      });

      song.remotePath = preparacao.caminho;
      song.cloudId = cadastro.musica.id;

      uploaded++;

    } catch (error) {
      console.error("Erro detalhado na nuvem:", error);
      ultimoErroNuvem = error.message;
    }

    try {
      await saveSong(song);
      imported++;
    } catch (error) {
      console.error("Erro ao salvar localmente:", error);
      showToast("Não foi possível guardar a música.");
    }
  }

  await refreshSongs();

  if (uploaded === files.length) {
    showToast(`${uploaded} música(s) enviada(s) para a nuvem!`);
  } else {
    showToast(
      `Erro na nuvem: ${ultimoErroNuvem.slice(0, 100)}`
    );
  }

  console.log("DETALHE DO ERRO NA NUVEM:", ultimoErroNuvem);
}

  let imported = 0;
  let uploaded = 0;
  let cloudErrors = 0;

  for (const file of files) {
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

    // Tenta enviar a música para a nuvem
    try {
      const preparacao = await chamarSupabase("preparar-envio");

      const uploadUrl = new URL(
        preparacao.url,
        SUPABASE_URL
      ).toString();

      const envio = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "audio/mpeg",
          "x-upsert": "false"
        },
        body: file
      });

      if (!envio.ok) {
        throw new Error("Falha ao enviar o arquivo.");
      }

      const cadastro = await chamarSupabase("salvar-musica", {
        titulo: song.title,
        artista: song.artist,
        caminho_arquivo: preparacao.caminho,
        tamanho_arquivo: file.size,
        tipo_arquivo: file.type || "audio/mpeg"
      });

      song.remotePath = preparacao.caminho;
      song.cloudId = cadastro.musica.id;

      uploaded++;

    } catch (error) {
      console.error("Erro ao enviar para a nuvem:", error);
      cloudErrors++;
    }

    // Salva também no próprio dispositivo
    try {
      await saveSong(song);
      imported++;
    } catch (error) {
      console.error("Erro ao salvar localmente:", error);
      showToast("Não foi possível guardar uma música.");
    }
  }

  await refreshSongs();

  if (cloudErrors === 0) {
    showToast(`${uploaded} música(s) enviada(s) para a nuvem!`);
  } else {
    showToast(
      `${imported} salva(s) no aparelho. ${uploaded} enviada(s) à nuvem.`
    );
  }
}

async function refreshSongs() {
  songs = await getAllSongs();
  renderAll();
}

function renderAll() {
  renderHome();
  renderLibrary();
  renderFavorites();
  renderSearch(document.getElementById("searchInput").value);
  renderPlaylist();
}

function createTrackElement(song, index) {
  const row = document.createElement("div");
  row.className = "track spotify-track";

  // Capa
  const cover = document.createElement("div");
  cover.className = "track-cover";
  cover.textContent = "♫";

  // Informações
  const info = document.createElement("div");
  info.className = "track-info";

  const title = document.createElement("strong");
  title.textContent = song.title;

  const artist = document.createElement("span");
  artist.textContent = song.artist || "Artista desconhecido";

  info.append(title, artist);

  // Botão reproduzir
  const play = document.createElement("button");
  play.className = "track-play";
  play.textContent = "▶";
  play.title = "Reproduzir";

  play.addEventListener("click", event => {
    event.stopPropagation();
    playSong(song.id);
  });

  // Favoritar
  const like = document.createElement("button");
  like.className = "track-like";
  like.textContent = song.favorite ? "♥" : "♡";
  like.title = "Favoritar";

  if (song.favorite) {
    like.classList.add("liked");
  }

  like.addEventListener("click", event => {
    event.stopPropagation();
    toggleLike(song.id);
  });

  // Mais opções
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

/* ==================================================
   PÁGINA INICIAL — NOVA VERSÃO
================================================== */

function renderHome() {
  const quick = document.getElementById("quickGrid");
  const mixes = document.getElementById("mixCards");
  const recent = document.getElementById("recentList");
  const empty = document.getElementById("emptyHome");

  quick.innerHTML = "";
  mixes.innerHTML = "";
  recent.innerHTML = "";

  empty.style.display = songs.length ? "none" : "block";

  // Cards de todas as músicas e favoritas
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
      description: `${songs.filter(song => song.favorite).length} favoritas`,
      icon: "♥",
      action: () => showPage("favoritesPage")
    }
  ];

  collections.forEach((collection, index) => {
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

  // Cada música em seu próprio quadrado
  songs.forEach(song => {
    const card = document.createElement("div");
    card.className = "card music-card";

    const cover = document.createElement("div");
    cover.className = "cover";
    cover.textContent = "♫";

    const title = document.createElement("strong");
    title.textContent = song.title;

    const artist = document.createElement("span");
    artist.textContent = song.artist || "Artista desconhecido";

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

  // Mantém a seção de reprodução recente
  songs.slice().reverse().slice(0, 8).forEach((song, index) => {
    recent.appendChild(createTrackElement(song, index));
  });
}

function createLibraryTrackElement(song) {
  const row = document.createElement("div");
  row.className = "library-track";

  // Capa da música
  const cover = document.createElement("div");
  cover.className = "library-track-cover";
  cover.textContent = "♫";

  // Informações da música
  const info = document.createElement("div");
  info.className = "library-track-info";

  const title = document.createElement("strong");
  title.textContent = song.title;

  const artist = document.createElement("span");
  artist.textContent = song.artist || "Artista desconhecido";

  info.append(title, artist);

  // Botão de reprodução
  const play = document.createElement("button");
  play.className = "library-track-play";
  play.textContent = "▶";
  play.title = "Reproduzir";

  play.addEventListener("click", event => {
    event.stopPropagation();
    playSong(song.id);
  });

  // Favoritar
  const like = document.createElement("button");
  like.className = "library-track-action";
  like.textContent = song.favorite ? "♥" : "♡";
  like.title = "Favoritar";

  if (song.favorite) {
    like.classList.add("liked");
  }

  like.addEventListener("click", event => {
    event.stopPropagation();
    toggleLike(song.id);
  });

  // Mais opções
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
      open.addEventListener("click", () => openPlaylist(playlist.id));

      row.append(cover, info, open);
      container.appendChild(row);
    });

    empty.style.display = playlists.length ? "none" : "block";
    return;
  }

  let filtered = songs;

  if (currentLibraryTab === "favorites") {
    filtered = songs.filter(song => song.favorite);
  }

  filtered.forEach(song => {
  container.appendChild(createLibraryTrackElement(song));
});

  empty.style.display = filtered.length ? "none" : "block";
}

function renderFavorites() {
  const container = document.getElementById("favoriteList");
  const empty = document.getElementById("favoriteEmpty");

  container.innerHTML = "";

  const favorites = songs.filter(song => song.favorite);

  favorites.forEach((song, index) => {
    container.appendChild(createTrackElement(song, index));
  });

  empty.style.display = favorites.length ? "none" : "block";
}

function renderSearch(query = "") {
  const container = document.getElementById("searchResults");
  const hint = document.getElementById("searchHint");

  container.innerHTML = "";

  const term = query.trim().toLowerCase();

  const results = songs.filter(song =>
    song.title.toLowerCase().includes(term) ||
    (song.artist || "").toLowerCase().includes(term) ||
    (song.album || "").toLowerCase().includes(term)
  );

  results.forEach((song, index) => {
    container.appendChild(createTrackElement(song, index));
  });

  hint.style.display = results.length ? "none" : "block";
}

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

async function playSong(id) {
  const song = songs.find(item => item.id === id);

  if (!song) return;

  currentSong = song;

  if (audio.dataset.songId !== song.id) {
    if (audio.src) URL.revokeObjectURL(audio.src);

    audio.src = URL.createObjectURL(song.file);
    audio.dataset.songId = song.id;
  }

  document.getElementById("nowTitle").textContent = song.title;
  document.getElementById("nowArtist").textContent =
    song.artist || "Artista desconhecido";

  document.getElementById("likeCurrent").textContent =
    song.favorite ? "♥" : "♡";

  document.getElementById("playButton").textContent = "Ⅱ";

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
    document.getElementById("playButton").textContent = "Ⅱ";
  } else {
    audio.pause();
    document.getElementById("playButton").textContent = "▶";
  }
}

function nextSong(direction = 1) {
  if (!songs.length) return;

  let index = songs.findIndex(song => song.id === currentSong?.id);

  if (shuffle) {
    index = Math.floor(Math.random() * songs.length);
  } else {
    index = (index + direction + songs.length) % songs.length;
  }

  playSong(songs[index].id);
}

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

function getPlaylists() {
  try {
    return JSON.parse(localStorage.getItem("playlists") || "[]");
  } catch {
    return [];
  }
}

function savePlaylists(playlists) {
  localStorage.setItem("playlists", JSON.stringify(playlists));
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

  document.getElementById("playlistTitle").textContent = playlist.name;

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
      playlist.songIds = playlist.songIds.filter(id => id !== song.id);
      savePlaylists(getPlaylists().map(item =>
        item.id === playlist.id ? playlist : item
      ));
      renderPlaylist();
    });

    row.appendChild(remove);
    container.appendChild(row);
  });

  empty.style.display = playlistSongs.length ? "none" : "block";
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
  const playlist = playlists.find(item => item.id === currentPlaylist);

  if (!playlist) return;

  const name = prompt("Novo nome da playlist:", playlist.name);

  if (!name || !name.trim()) return;

  playlist.name = name.trim();
  savePlaylists(playlists);

  renderPlaylist();
}

function deleteCurrentPlaylist() {
  if (!currentPlaylist) return;

  if (!confirm("Deseja excluir esta playlist?")) return;

  const playlists = getPlaylists().filter(item =>
    item.id !== currentPlaylist
  );

  savePlaylists(playlists);
  currentPlaylist = null;

  showPage("libraryPage");
  showToast("Playlist excluída.");
}

function addInputListener(id) {
  document.getElementById(id).addEventListener("change", async event => {
    await importFiles(event.target.files);
    event.target.value = "";
  });
}

addInputListener("fileInput");
addInputListener("emptyFileInput");
addInputListener("libraryFileInput");

document.querySelectorAll(".nav-item[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-page]:not(.nav-item)").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-library]").forEach(button => {
  button.addEventListener("click", () => {
    currentLibraryTab = button.dataset.library;

    document.querySelectorAll("[data-library]").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

    renderLibrary();
  });
});

document.querySelectorAll(".chip").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(chip =>
      chip.classList.remove("active")
    );

    button.classList.add("active");

    const filter = button.dataset.filter;

    if (filter === "favorites") {
      showPage("favoritesPage");
    } else if (filter === "music") {
      currentLibraryTab = "songs";
      showPage("libraryPage");
    } else {
      showPage("homePage");
    }
  });
});

document.getElementById("createPlaylist").addEventListener("click", createPlaylist);

document.getElementById("searchInput").addEventListener("input", event => {
  renderSearch(event.target.value);
});

document.getElementById("playButton").addEventListener("click", togglePlay);

document.getElementById("nextButton").addEventListener("click", () => nextSong(1));
document.getElementById("prevButton").addEventListener("click", () => nextSong(-1));

document.getElementById("likeCurrent").addEventListener("click", () => {
  if (currentSong) toggleLike(currentSong.id);
});

document.getElementById("shuffleButton").addEventListener("click", () => {
  shuffle = !shuffle;
  document.getElementById("shuffleButton").style.color =
    shuffle ? "var(--green)" : "";
  showToast(shuffle ? "Modo aleatório ativado." : "Modo aleatório desativado.");
});

document.getElementById("volume").addEventListener("input", event => {
  audio.volume = Number(event.target.value);
});

document.getElementById("seek").addEventListener("input", event => {
  if (audio.duration) {
    audio.currentTime = (Number(event.target.value) / 1000) * audio.duration;
  }
});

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

document.getElementById("playlistPlay").addEventListener("click", () => {
  const playlist = getPlaylists().find(item =>
    item.id === currentPlaylist
  );

  if (!playlist) return;

  const firstSong = songs.find(song =>
    playlist.songIds.includes(song.id)
  );

  if (firstSong) playSong(firstSong.id);
});

document.getElementById("renamePlaylist").addEventListener("click", renameCurrentPlaylist);
document.getElementById("deletePlaylist").addEventListener("click", deleteCurrentPlaylist);

async function startApp() {
  try {
    db = await openDatabase();
    await refreshSongs();
  } catch (error) {
    console.error(error);
    showToast("Erro ao abrir sua biblioteca.");
  }

  audio.volume = 0.8;

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./service-worker.js")
      .catch(error => console.error("Service Worker:", error));
  }
}

startApp();
testarConexao();
