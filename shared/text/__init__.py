"""Text for the image and vector apps: fonts of the computer, lines, and letters as outlines.

    from text import engine, fonts
    fonts.scan(cache_file)                       # once, before the first question
    out = engine.layout(text)                    # where everything stands
    engine.outlines(text)                        # the letters as closed paths

`engine.py` says what a text looks like. Needs uharfbuzz and fonttools in the app's requirements.txt."""
