# Crea index.json con la lista de fotos de LSC70 (por persona y seña).
# Uso:  py tools/lsc70/indice.py C:/Users/MIGUEL/datasets/LSC70
import os, json, re, sys
root = os.path.join(sys.argv[1], 'data', 'LSC70')
index = {}
for sub in ['LSC70W', 'LSC70AN']:
    for person in sorted(os.listdir(os.path.join(root, sub))):
        for sign in sorted(os.listdir(os.path.join(root, sub, person))):
            folder = os.path.join(root, sub, person, sign)
            if not os.path.isdir(folder):
                continue
            def frame_number(name):
                found = re.findall(r'_(\d+)_?\.jpg$', name, re.I)
                return int(found[0]) if found else 99
            files = sorted((f for f in os.listdir(folder) if f.lower().endswith('.jpg')), key=frame_number)
            index.setdefault(sub, {}).setdefault(person, {})[sign] = [f'data/LSC70/{sub}/{person}/{sign}/{f}' for f in files]
with open(os.path.join(sys.argv[1], 'index.json'), 'w') as out:
    json.dump(index, out)
print('Listo:', {k: len(v) for k, v in index.items()}, 'personas')
