ALTER TABLE bills
 ADD COLUMN vat_category text NOT NULL DEFAULT 'Unclassified'
 CHECK(vat_category IN ('Unclassified','Taxable','Exempt','Zero-rated','Taxable import','Exempt import','Capital taxable','Capital taxable import')),
 ADD COLUMN input_tax_claimable numeric(5,2) NOT NULL DEFAULT 0
 CHECK(input_tax_claimable BETWEEN 0 AND 100);

UPDATE bills
SET vat_category='Taxable',
    input_tax_claimable=CASE WHEN type='Purchase' THEN 100 ELSE 0 END
WHERE tax_rate>0;

CREATE INDEX bills_vat_period ON bills(type,status,bill_date,vat_category);
