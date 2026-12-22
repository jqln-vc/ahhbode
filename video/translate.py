"""Translate transcript lines on this computer, with no tokens.

Models: quickmt (CC BY 4.0), https://huggingface.co/quickmt. They run on CTranslate2, which faster-whisper already installs.
Ukrainian and Portuguese meet through English.
"""
import models


def route(source, to):
    """Model names, in order."""
    if source not in ("uk", "en", "pt"):
        raise ValueError("The spoken language is not known. Make the transcript again and choose the language.")
    if source == to:
        raise ValueError("The recording is already in this language.")
    return [f"translate-{a}-{b}" for a, b in ([(source, to)] if "en" in (source, to) else [(source, "en"), ("en", to)])]


def translate(lines, steps, progress):
    import ctranslate2
    import sentencepiece
    for i, name in enumerate(steps):
        folder = models.path(name).parent
        reader, writer = (sentencepiece.SentencePieceProcessor(model_file=str(folder / f"{side}.spm.model")) for side in ("src", "tgt"))
        model, done = ctranslate2.Translator(str(folder), device="cpu", compute_type="auto"), []
        for at in range(0, len(lines), 16):
            batch = [reader.encode(line, out_type=str) + ["</s>"] for line in lines[at:at + 16]]
            done += [writer.decode(answer.hypotheses[0]) for answer in model.translate_batch(batch, beam_size=2, max_decoding_length=256)]
            progress((i + len(done) / len(lines)) / len(steps))
        lines = done
    return lines
