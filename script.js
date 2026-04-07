const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// 状態管理
const state = {
    isPlaying: false,
    currentStep: 0,
    tempo: 100,
    nextNoteTime: 0,
    lookahead: 25.0,
    scheduleAheadTime: 0.1,
    timerId: null,
    rhythmId: 0,
    slots: Array(8).fill(null),
};

// リズム盤のスロットとパーツの要素
const board = document.getElementById('rhythm-board');
const slots = document.querySelectorAll('.slot');
const parts = document.querySelectorAll('.part');
const playBtn = document.getElementById('play-btn');
const clearBtn = document.getElementById('clear-btn');
const rhythmSelect = document.getElementById('rhythm-select');
const playhead = document.getElementById('playhead');
const boardContainer = document.querySelector('.rhythm-board-container');

// --- 音源合成ロジック ---

// ボディパーツの音 (SE)
const sounds = {
    head: (time) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, time);
        osc.frequency.exponentialRampToValueAtTime(440, time + 0.1);
        gain.gain.setValueAtTime(0.4, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + 0.1);
    },
    shoulder: (time) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(440, time);
        osc.frequency.exponentialRampToValueAtTime(220, time + 0.08);
        gain.gain.setValueAtTime(0.3, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.08);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + 0.08);
    },
    hand: (time) => {
        const bufferSize = audioCtx.sampleRate * 0.1;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
        const noise = audioCtx.createBufferSource();
        noise.buffer = buffer;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.5, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
        noise.connect(gain);
        gain.connect(audioCtx.destination);
        noise.start(time);
    },
    knee: (time) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(150, time);
        osc.frequency.exponentialRampToValueAtTime(60, time + 0.15);
        gain.gain.setValueAtTime(0.6, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.15);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + 0.15);
    },
    foot: (time) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.frequency.setValueAtTime(150, time);
        osc.frequency.exponentialRampToValueAtTime(0.01, time + 0.12);
        gain.gain.setValueAtTime(1.2, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.12);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + 0.12);
    }
};

// 伴奏用のシンセ音
const synth = {
    bass: (freq, time, duration) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, time);
        const lowpass = audioCtx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(400, time);
        gain.gain.setValueAtTime(0.15, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + duration);
        osc.connect(lowpass);
        lowpass.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + duration);
    },
    chord: (freqs, time, duration) => {
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.08, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + duration);
        freqs.forEach(f => {
            const osc = audioCtx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(f, time);
            osc.connect(gain);
            osc.start(time);
            osc.stop(time + duration);
        });
        gain.connect(audioCtx.destination);
    },
    drum: (time, type) => {
        if (type === 'kick') {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.frequency.setValueAtTime(150, time);
            osc.frequency.exponentialRampToValueAtTime(40, time + 0.1);
            gain.gain.setValueAtTime(0.3, time);
            gain.gain.exponentialRampToValueAtTime(0.01, time + 0.1);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(time);
            osc.stop(time + 0.1);
        } else if (type === 'snare') {
            const bufferSize = audioCtx.sampleRate * 0.05;
            const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
            const noise = audioCtx.createBufferSource();
            noise.buffer = buffer;
            const gain = audioCtx.createGain();
            gain.gain.setValueAtTime(0.2, time);
            gain.gain.exponentialRampToValueAtTime(0.01, time + 0.05);
            noise.connect(gain);
            gain.connect(audioCtx.destination);
            noise.start(time);
        }
    }
};

// 音楽パターンの定義 (和音とベースライン)
const C_MAJ = [261.63, 329.63, 392.00];
const F_MAJ = [349.23, 440.00, 523.25];
const G_MAJ = [392.00, 493.88, 587.33];
const A_MIN = [220.00, 261.63, 329.63];

const rhythmPatterns = [
    { 
        name: "ゆったりお星さま", bpm: 60, 
        music: (step, time) => {
            if (step % 4 === 0) synth.chord(C_MAJ, time, 2);
            if (step % 2 === 0) synth.bass(130.81, time, 0.5); // C2
        }
    },
    { 
        name: "たのしいお散歩", bpm: 80,
        music: (step, time) => {
            const chord = step < 4 ? C_MAJ : F_MAJ;
            const root = step < 4 ? 130.81 : 87.31;
            if (step % 2 === 0) synth.chord(chord, time, 0.4);
            synth.bass(root, time, 0.2);
            if (step % 4 === 0) synth.drum(time, 'kick');
            if (step % 4 === 2) synth.drum(time, 'snare');
        }
    },
    { 
        name: "きらきらポップス", bpm: 100,
        music: (step, time) => {
            const freqs = [A_MIN, F_MAJ, C_MAJ, G_MAJ];
            const roots = [110, 87.31, 130.81, 98];
            if (step % 2 === 0) synth.chord(freqs[Math.floor(step/2)], time, 0.3);
            synth.bass(roots[Math.floor(step/2)], time, 0.1);
            synth.drum(time, step % 2 === 0 ? 'kick' : 'snare');
        }
    },
    { 
        name: "ノリノリダンス", bpm: 120,
        music: (step, time) => {
            synth.bass(step % 2 === 0 ? 110 : 164.81, time, 0.1); // A2, E3
            if (step % 4 === 0) synth.chord(A_MIN, time, 0.2);
            synth.drum(time, 'kick');
        }
    },
    { 
        name: "いそげテクノ", bpm: 140,
        music: (step, time) => {
            synth.bass(110 + (step % 4) * 20, time, 0.05);
            if (step % 8 === 0) synth.chord(A_MIN, time, 0.1);
            if (step % 2 === 0) synth.drum(time, 'kick');
        }
    },
    { 
        name: "スーパースピード", bpm: 160,
        music: (step, time) => {
            synth.bass(130.81, time, 0.04);
            if (step % 4 === 0) synth.drum(time, 'snare');
        }
    },
    { 
        name: "スイングジャズ", bpm: 90,
        music: (step, time) => {
            // スイング風のタイミング調整は簡易的に
            const root = step < 4 ? 130.81 : 98;
            if (step % 2 === 0) {
                synth.chord(step < 4 ? C_MAJ : G_MAJ, time, 0.3);
                synth.bass(root, time, 0.2);
            }
            if (step % 4 === 0) synth.drum(time, 'kick');
        }
    },
    { 
        name: "ワルツ", bpm: 70,
        music: (step, time) => {
            // 3拍子風（8ステップを3拍子2回+2余りとして使用するか、ループを調整）
            const waltzStep = step % 6;
            if (waltzStep === 0) {
                synth.bass(130.81, time, 0.4);
                synth.drum(time, 'kick');
            } else if (waltzStep === 1 || waltzStep === 2) {
                synth.chord(C_MAJ, time, 0.2);
                synth.drum(time, 'snare');
            }
        }
    },
    { 
        name: "お祭りサンバ", bpm: 110,
        music: (step, time) => {
            const syncopation = [0, 2, 3, 5, 6];
            if (syncopation.includes(step)) {
                synth.bass(87.31, time, 0.1);
                synth.drum(time, 'snare');
            }
            if (step % 4 === 0) synth.chord(F_MAJ, time, 0.2);
        }
    },
    { 
        name: "王様の行進", bpm: 110,
        music: (step, time) => {
            if (step % 4 === 0) {
                synth.chord(G_MAJ, time, 0.4);
                synth.bass(98, time, 0.3);
            }
            synth.drum(time, 'kick');
            if (step % 2 === 1) synth.drum(time, 'snare');
        }
    }
];

// スケジューラー
function nextNote() {
    const secondsPerBeat = 60.0 / state.tempo / 2; // 8分音符相当
    state.nextNoteTime += secondsPerBeat;
    state.currentStep = (state.currentStep + 1) % 8;
}

function scheduleNote(step, time) {
    // 1. 伴奏（ミュージック）の再生
    rhythmPatterns[state.rhythmId].music(step, time);

    // 2. ユーザーが置いたパーツの音
    const type = state.slots[step];
    if (type && sounds[type]) {
        sounds[type](time);
        
        // 視覚効果
        setTimeout(() => {
            slots[step].classList.add('active');
            setTimeout(() => slots[step].classList.remove('active'), 150);
        }, (time - audioCtx.currentTime) * 1000);
    }

    // 3. 再生ヘッドの移動
    setTimeout(() => {
        const containerRect = boardContainer.getBoundingClientRect();
        const slotRect = slots[step].getBoundingClientRect();
        
        playhead.style.display = 'block';
        playhead.style.left = (slotRect.left - containerRect.left) + 'px';
    }, (time - audioCtx.currentTime) * 1000);
}

function scheduler() {
    while (state.nextNoteTime < audioCtx.currentTime + state.scheduleAheadTime) {
        scheduleNote(state.currentStep, state.nextNoteTime);
        nextNote();
    }
    state.timerId = setTimeout(scheduler, state.lookahead);
}

// UIイベント制御
playBtn.addEventListener('click', async () => {
    if (audioCtx.state === 'suspended') await audioCtx.resume();

    if (!state.isPlaying) {
        state.isPlaying = true;
        state.currentStep = 0;
        state.nextNoteTime = audioCtx.currentTime;
        playBtn.innerText = "ストップ";
        playBtn.classList.add('secondary');
        scheduler();
    } else {
        state.isPlaying = false;
        clearTimeout(state.timerId);
        playBtn.innerText = "さいせい";
        playBtn.classList.remove('secondary');
        playhead.style.display = 'none';
    }
});

rhythmSelect.addEventListener('change', (e) => {
    state.rhythmId = parseInt(e.target.value);
    state.tempo = rhythmPatterns[state.rhythmId].bpm;
});

clearBtn.addEventListener('click', () => {
    state.slots.fill(null);
    slots.forEach(slot => {
        slot.innerHTML = '';
        slot.classList.remove('filled');
    });
});

// ドラッグ＆ドロップ
parts.forEach(part => {
    part.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('type', e.target.closest('.part').dataset.type);
        e.target.closest('.part').classList.add('dragging');
    });
    part.addEventListener('dragend', (e) => {
        e.target.closest('.part').classList.remove('dragging');
    });
    part.addEventListener('click', async () => {
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        sounds[part.dataset.type](audioCtx.currentTime);
    });
});

slots.forEach(slot => {
    slot.addEventListener('dragover', e => e.preventDefault());
    slot.addEventListener('drop', e => {
        e.preventDefault();
        const type = e.dataTransfer.getData('type');
        const index = parseInt(slot.dataset.index);
        state.slots[index] = type;
        const img = document.createElement('img');
        img.src = `assets/${type}.png`;
        slot.innerHTML = '';
        slot.appendChild(img);
        slot.classList.add('filled');
        sounds[type](audioCtx.currentTime);
    });
    slot.addEventListener('click', () => {
        const index = parseInt(slot.dataset.index);
        state.slots[index] = null;
        slot.innerHTML = '';
        slot.classList.remove('filled');
    });
});

state.tempo = rhythmPatterns[0].bpm;
