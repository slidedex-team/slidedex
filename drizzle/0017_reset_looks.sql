-- A personalização do personagem está sendo refeita: os visuais salvos voltam ao original.
UPDATE `campaigns` SET `state` = json_remove(`state`, '$.look') WHERE json_extract(`state`, '$.look') IS NOT NULL;
