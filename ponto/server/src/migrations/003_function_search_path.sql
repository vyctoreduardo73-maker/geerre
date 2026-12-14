-- Fixa o search_path da função de imutabilidade (boa prática de segurança; ela não referencia tabelas)
ALTER FUNCTION forbid_mutation() SET search_path = '';
